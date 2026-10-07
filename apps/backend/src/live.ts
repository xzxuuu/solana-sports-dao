/**
 * Live keeper. Mirrors the paper flow onto Solana and Polymarket:
 *
 *   form open   open the round on chain, take the opening balance check, and
 *               create a proposal per slate side; holders file signed cards
 *   all day     random balance checks lower each wallet's weight to its dip
 *   close       record_tally posts the cards' tally and their digest, then
 *               execute_book sends the stake to the Polymarket bridge deposit
 *   funding     once bridged collateral lands on Polygon, buy each line
 *   resolved    redeem winners, send collateral back through the bridge
 *   distributed publish the payout root so holders can claim
 *
 * This path has not been run against mainnet keys. Every stage is idempotent
 * per round and records its progress on `Execution.stage`.
 */
import type { Bet, Execution, Proposal, Round } from "@prisma/client";
import { cardsDigest } from "@dao-bet/shared";
import { prisma } from "./db";
import { config } from "./config";
import { exactTally } from "./cards";
import { roundDistribution } from "./payouts";
import { lamportsToUsdc, solUsd } from "./prices";
import { createDepositAddresses, createWithdrawAddresses, bridgeStatus } from "./polymarket/bridge";
import { placeOutcomeBuy } from "./polymarket/clob";
import { collateralBalance, positionBalance, sendSigned, signCollateralTransfer } from "./polymarket/polygon";
import { redeemWinningShares } from "./polymarket/redeem";
import { openHolderSnapshot, takeClosingCheck, takeDueChecks } from "./holders";
import { readGovernanceBalances, snapshotTree } from "./solana/snapshot";
import {
  bridgeDepositOnChain,
  createOnChainProposals,
  depositCreatorSurplus,
  distributeOnChain,
  ensureKeeperUsdcAccount,
  executeOnChainBook,
  fetchOnChainRound,
  keeperUsdcBalance,
  keeperWallet,
  openOnChainRound,
  recordTallyOnChain,
  setBridgeDepositOnChain,
  setSnapshotRootOnChain,
} from "./solana/treasury";

/**
 * Make sure execute_book will send the stake to the bridge address Polymarket
 * issues for the keeper's Polygon wallet today. A stale address would send
 * the day's stake somewhere nobody can credit it.
 */
async function ensureBridgeDeposit(): Promise<void> {
  const { svm } = await createDepositAddresses(config.polygonWallet as `0x${string}`);
  if (!svm) throw new Error("the bridge didn't return a Solana deposit address");
  if ((await bridgeDepositOnChain()) !== svm) {
    await setBridgeDepositOnChain(svm);
    console.log(`bridge deposit address updated to ${svm}`);
  }
}

export async function syncLiveRound(roundId: number): Promise<void> {
  if (!(await fetchOnChainRound(roundId))) {
    await ensureBridgeDeposit();
    await openOnChainRound(roundId);
  }
  const round = await prisma.round.findUniqueOrThrow({ where: { id: roundId } });
  if (round.samplesTaken === 0) {
    const balances = await readGovernanceBalances();
    if (balances) {
      await openHolderSnapshot(roundId, balances);
      await publishSnapshotRoot(roundId);
    }
  } else if ((await takeDueChecks(roundId, readGovernanceBalances)) > 0) {
    await publishSnapshotRoot(roundId);
  }
  const proposals = await prisma.proposal.findMany({ where: { roundId }, orderBy: { index: "asc" } });
  await createOnChainProposals(roundId, proposals);
}

/** Put the current holder weights on chain, so anyone can check a card's weight against them. */
async function publishSnapshotRoot(roundId: number): Promise<void> {
  const rows = await prisma.holderSnapshot.findMany({ where: { roundId } });
  const tree = snapshotTree(new Map(rows.map((row) => [row.wallet, BigInt(row.amount)])));
  if (!tree) return;
  await setSnapshotRootOnChain(roundId, tree.root, tree.supply);
  await prisma.round.update({ where: { id: roundId }, data: { snapshotRoot: Buffer.from(tree.root).toString("hex") } });
}

export async function executeLiveBook(round: Round & { proposals: Proposal[] }): Promise<void> {
  const existing = await fetchOnChainRound(round.id);
  if (!existing) throw new Error(`round ${round.id} was never opened on chain`);
  let onChain = existing;
  // If a previous tick got partway through, pick up where it stopped instead of retrying a finished step.
  if ("open" in existing.status) {
    if (existing.totalVoteWeight.isZero()) {
      // Weights are final only after the closing balance check.
      await takeClosingCheck(round.id, readGovernanceBalances);
      await publishSnapshotRoot(round.id);
      await postTally(round.id, existing.proposalCount);
    }
    await ensureBridgeDeposit();
    onChain = await executeOnChainBook(round.id);
  }
  // The chain is the record of which cards were tallied; keep the published root in step with it.
  const root = Buffer.from(onChain.cardsRoot).toString("hex");
  if (/[^0]/.test(root) && round.cardsRoot !== root) {
    await prisma.round.update({ where: { id: round.id }, data: { cardsRoot: root } });
  }
  if ("cancelled" in onChain.status) {
    await prisma.round.update({ where: { id: round.id }, data: { status: "cancelled" } });
    return;
  }
  const usd = await solUsd();
  const stake = BigInt(onChain.stakeLamports.toString());
  const lines = onChain.book.slice(0, onChain.bookLen);
  const byIndex = new Map(round.proposals.map((proposal) => [proposal.index, proposal]));
  await prisma.$transaction([
    prisma.bet.createMany({
      data: lines.map((line) => {
        const lamports = BigInt(line.stakeLamports.toString());
        const proposal = byIndex.get(line.proposalIndex);
        return {
          roundId: round.id,
          proposalIndex: line.proposalIndex,
          crowd: proposal?.crowd ?? 0,
          stakeShare: Number(lamports) / Number(stake),
          stakeLamports: lamports.toString(),
          stakeUsdc: lamportsToUsdc(lamports, usd).toString(),
          entryPrice: proposal?.price ?? 0.5,
        };
      }),
    }),
    prisma.execution.create({ data: { roundId: round.id, mode: "live", stage: "funding" } }),
    prisma.round.update({
      where: { id: round.id },
      data: { status: "executed", solUsd: usd, stakeLamports: stake.toString(), stakeUsdc: lamportsToUsdc(stake, usd).toString() },
    }),
  ]);
}

/** Post the signed cards' tally and their digest on chain, so execute_book bets what the cards said. */
async function postTally(roundId: number, proposalCount: number): Promise<void> {
  // A day with no cards still posts an (empty) tally: execute_book waits for one.
  const tally = await exactTally(prisma, roundId);
  const cards = await prisma.card.findMany({ where: { roundId, signature: { not: null } } });
  const root = cardsDigest(cards.map((card) => ({ voter: card.voter, message: card.message ?? "", signature: card.signature ?? "" })));
  const votes = Array.from({ length: proposalCount }, (_, index) => tally.votes.get(index) ?? 0n);
  await recordTallyOnChain(roundId, votes, tally.totalWeight, root);
  await prisma.round.update({ where: { id: roundId }, data: { cardsRoot: Buffer.from(root).toString("hex") } });
}

/** Everything the follow-up touches outside the database. Tests swap these for fakes. */
const io = {
  collateralBalance,
  positionBalance,
  placeOutcomeBuy,
  redeemWinningShares,
  createWithdrawAddresses,
  signCollateralTransfer,
  sendSigned,
  bridgeStatus,
  keeperWallet,
  keeperUsdcBalance,
  ensureKeeperUsdcAccount,
  fetchOnChainRound,
  distributeOnChain,
  depositCreatorSurplus,
};
export type LiveIo = typeof io;
export function useLiveIo(overrides: Partial<LiveIo>): void {
  Object.assign(io, overrides);
}

export async function liveFollowUp(): Promise<void> {
  await io.depositCreatorSurplus().catch((error: unknown) => console.warn("creator fee sweep skipped", error));
  const executions = await prisma.execution.findMany({
    where: { mode: "live", stage: { not: "distributed" } },
    orderBy: { roundId: "asc" },
  });
  for (const { roundId } of executions) {
    // One round's trouble (an unfilled order, a slow bridge) shouldn't hold up the others.
    try {
      await advance(roundId);
    } catch (error) {
      console.warn(`round ${roundId} follow-up failed`, error);
      await prisma.execution.update({ where: { roundId }, data: { detail: String(error).slice(0, 500) } });
    }
  }
}

async function advance(roundId: number): Promise<void> {
  const load = () =>
    prisma.execution.findUniqueOrThrow({ where: { roundId }, include: { round: { include: { bets: true, proposals: true } } } });
  let execution = await load();
  if (execution.stage === "funding") {
    await placeOrders(execution);
    execution = await load();
  }
  if (execution.stage === "ordered") {
    await redeemAndWithdraw(execution);
    execution = await load();
  }
  if (execution.stage === "withdrawing") await distribute(execution);
}

type LiveExecution = Execution & { round: Round & { bets: Bet[]; proposals: Proposal[] } };

const CENT = 10_000n;

/**
 * A bet's share of the round's collateral budget, in base units, rounded down
 * to the cent like the CLOB rounds a market buy, so the ledger matches what
 * was actually spent. The remainder stays in the round's held collateral.
 */
function betAmount(budget: bigint, bet: Bet): bigint {
  return (((budget * BigInt(Math.round(bet.stakeShare * 1_000_000))) / 1_000_000n) / CENT) * CENT;
}

const UNFILLED = "unfilled";
const PLACING = "placing";

/**
 * Wait for the bridged stake, then spend it on the book in proportion to each
 * line's share. Every round shares one Polygon wallet, so a round only counts
 * collateral that no other round has set aside.
 */
async function placeOrders(execution: LiveExecution): Promise<void> {
  const { round } = execution;
  let budget = execution.budgetUsdc === null ? null : BigInt(execution.budgetUsdc);
  if (budget === null) {
    const expected = BigInt(round.stakeUsdc);
    const others = await prisma.execution.findMany({ where: { mode: "live", stage: "ordered", roundId: { not: round.id } } });
    const reserved = others.reduce((sum, other) => sum + BigInt(other.heldUsdc), 0n);
    const balance = await io.collateralBalance();
    const available = balance > reserved ? balance - reserved : 0n;
    // The bridge swaps SOL to collateral at its own rate; anything within half of the estimate has landed.
    if (available * 2n < expected) return;
    budget = available < expected ? available : expected;
    // Fixed once, so a retry after a partial fill doesn't re-split a smaller balance.
    await prisma.execution.update({ where: { roundId: round.id }, data: { budgetUsdc: budget.toString() } });
  }

  for (const bet of round.bets) {
    if (bet.orderId && bet.orderId !== PLACING) continue;
    const proposal = round.proposals.find((item) => item.index === bet.proposalIndex);
    if (!proposal) continue;
    // A crash between sending an order and saving its id: if the shares are there, it filled.
    if (bet.orderId === PLACING && (await io.positionBalance(proposal.tokenId)) > 0n) {
      await prisma.bet.update({ where: { id: bet.id }, data: { orderId: "recovered" } });
      continue;
    }
    await prisma.bet.update({ where: { id: bet.id }, data: { orderId: PLACING } });
    try {
      const order = await io.placeOutcomeBuy({
        conditionId: proposal.conditionId,
        tokenId: proposal.tokenId,
        negRisk: proposal.negRisk,
        usdcAmount: Number(betAmount(budget, bet)) / 1e6,
      });
      await prisma.bet.update({ where: { id: bet.id }, data: { orderId: order.orderId } });
    } catch (error) {
      // Orders are fill-or-kill, so a failed one spent nothing. Keep trying until the game starts,
      // then give up on the line: its stake rides back with the withdrawal.
      if (Date.now() < proposal.gameStart.getTime()) {
        await prisma.bet.update({ where: { id: bet.id }, data: { orderId: null } });
        throw error;
      }
      await prisma.bet.update({
        where: { id: bet.id },
        data: { orderId: UNFILLED, status: "void", payoutUsdc: bet.stakeUsdc },
      });
    }
  }

  const bets = await prisma.bet.findMany({ where: { roundId: round.id } });
  const spent = bets.filter((bet) => bet.orderId !== UNFILLED).reduce((sum, bet) => sum + betAmount(budget, bet), 0n);
  await prisma.execution.update({
    where: { roundId: round.id },
    data: { stage: "ordered", heldUsdc: (budget - spent).toString() },
  });
}

/**
 * After every line resolves, redeem the round's shares and send what it's owed
 * back to Solana: its unspent budget plus what its shares redeemed for. Only
 * one round withdraws at a time, so each arrival on Solana is unambiguous.
 */
async function redeemAndWithdraw(execution: LiveExecution): Promise<void> {
  const { round } = execution;
  if (round.bets.some((bet) => bet.status === "pending")) return;
  const busy = await prisma.execution.count({ where: { mode: "live", stage: "withdrawing", roundId: { not: round.id } } });
  if (busy > 0) return;

  if (execution.withdrawRaw === null) {
    let proceeds = 0n;
    for (const bet of round.bets) {
      if (!bet.orderId || bet.orderId === UNFILLED) continue;
      if (bet.status === "lost") {
        if (bet.payoutUsdc !== "0") await prisma.bet.update({ where: { id: bet.id }, data: { payoutUsdc: "0" } });
        continue;
      }
      const proposal = round.proposals.find((item) => item.index === bet.proposalIndex);
      if (!proposal) continue;
      let value = BigInt(bet.payoutUsdc);
      if (bet.redeemTx === null || bet.redeemTx === PLACING) {
        const shares = await io.positionBalance(proposal.tokenId);
        if (bet.redeemTx === null) {
          // Shares and collateral both use 6 decimals. A winning share redeems for 1, a void one for half.
          value = bet.status === "won" ? shares : shares / 2n;
          // Record the value before redeeming, so a crash afterwards can't lose track of it.
          await prisma.bet.update({ where: { id: bet.id }, data: { payoutUsdc: value.toString(), redeemTx: PLACING } });
        }
        const tx = shares > 0n ? await io.redeemWinningShares(proposal) : "already-redeemed";
        await prisma.bet.update({ where: { id: bet.id }, data: { redeemTx: tx } });
      }
      proceeds += value;
    }

    const amount = BigInt(execution.heldUsdc) + proceeds;
    if (amount === 0n) {
      await prisma.execution.update({ where: { roundId: round.id }, data: { stage: "withdrawing", withdrawUsdc: "0", detail: "nothing to withdraw" } });
      return;
    }
    await io.ensureKeeperUsdcAccount();
    const withdraw = await io.createWithdrawAddresses({
      polygonWallet: config.polygonWallet as `0x${string}`,
      recipientAddr: io.keeperWallet(),
    });
    const signed = await io.signCollateralTransfer(withdraw.evm, amount);
    execution = {
      ...execution,
      ...(await prisma.execution.update({
        where: { roundId: round.id },
        data: { withdrawUsdc: amount.toString(), withdrawTo: withdraw.evm, withdrawTx: signed.hash, withdrawRaw: signed.raw },
      })),
    };
  }

  const sent = await io.sendSigned(execution.withdrawRaw as `0x${string}`, execution.withdrawTx as `0x${string}`);
  if (sent === "stale") {
    // The nonce went elsewhere, so this transfer can never land. Sign it again next tick.
    await prisma.execution.update({ where: { roundId: round.id }, data: { withdrawTx: null, withdrawRaw: null } });
    return;
  }
  await prisma.execution.update({
    where: { roundId: round.id },
    data: { stage: "withdrawing", detail: `sent ${execution.withdrawUsdc} to ${execution.withdrawTo} in ${execution.withdrawTx}` },
  });
}

const BRIDGE_IN_FLIGHT = new Set(["DEPOSIT_DETECTED", "PROCESSING", "ORIGIN_TX_CONFIRMED", "SUBMITTED"]);

/**
 * Once the withdrawal reaches the keeper's wallet, move it into the dividend
 * vault and publish the claim root in one transaction (or record the loss).
 */
async function distribute(execution: LiveExecution): Promise<void> {
  const { round } = execution;
  // A crash after distributing but before saving: the chain already has it.
  const onChain = await io.fetchOnChainRound(round.id);
  if (onChain && !("executed" in onChain.status)) {
    await finish(round.id, BigInt(onChain.payoutUsdc.toString()), "recovered");
    return;
  }

  let payout = 0n;
  if (BigInt(execution.withdrawUsdc ?? "0") > 0n && execution.withdrawTo) {
    const transfers = await io.bridgeStatus(execution.withdrawTo);
    if (!transfers.some((transfer) => transfer.status === "COMPLETED")) return;
    if (transfers.some((transfer) => BRIDGE_IN_FLIGHT.has(transfer.status ?? ""))) return;
    payout = await io.keeperUsdcBalance();
    if (payout === 0n) return;
  }
  const tree = await roundDistribution(round.id, payout);
  // With nobody to pay, the USDC stays in the keeper's wallet and rides into the next round.
  const paid = tree ? payout : 0n;
  const signature = await io.distributeOnChain(round.id, paid, tree?.root ?? new Uint8Array(32), paid);
  await finish(round.id, paid, signature);
}

async function finish(roundId: number, payout: bigint, signature: string): Promise<void> {
  await prisma.$transaction([
    prisma.round.update({ where: { id: roundId }, data: { payoutUsdc: payout.toString() } }),
    prisma.execution.update({ where: { roundId }, data: { stage: "distributed", signature } }),
  ]);
}
