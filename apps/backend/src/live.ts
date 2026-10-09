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
import { HOLDER_SHARE_BPS, MIN_START_AFTER_LOCK_MINUTES, ORDER_LEAD_MINUTES, cardsDigest, fillDecision } from "@dao-bet/shared";
import { prisma } from "./db";
import { config } from "./config";
import { exactTally } from "./cards";
import { roundDistribution } from "./payouts";
import { currentSolUsd, lamportsToUsdc } from "./prices";
import { createDepositAddresses, createWithdrawAddresses, bridgeStatus } from "./polymarket/bridge";
import { fetchPrices } from "./polymarket/gamma";
import { OrderKilledError, placeOutcomeBuy } from "./polymarket/clob";
import { TransferReverted, collateralBalance, positionBalance, sendSigned, signCollateralTransfer } from "./polymarket/polygon";
import { ownFills } from "./polymarket/fills";
import { redeemWinningShares } from "./polymarket/redeem";
import { openHolderSnapshot, takeClosingCheck, takeDueChecks } from "./holders";
import { claimCarry } from "./carry";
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
  // Read the price before the chain moves: if the feed is down the close waits a tick, rather than executing the day on a guess.
  const usd = await io.solUsd();
  const existing = await fetchOnChainRound(round.id);
  if (!existing) throw new Error(`round ${round.id} was never opened on chain`);
  let onChain = existing;
  // If a previous tick got partway through, pick up where it stopped instead of retrying a finished step.
  if ("open" in existing.status) {
    // An empty tally is still a tally: once posted, record_tally refuses a second, so this must key on the chain's flag.
    if (!existing.tallied) {
      // A ballot that passed the deadline may still be committing. Wait for it, so the tally reads every card that was accepted.
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BigInt(round.id)})`;
      });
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
  const stake = BigInt(onChain.stakeLamports.toString());
  const lines = onChain.book.slice(0, onChain.bookLen);
  const byIndex = new Map(round.proposals.map((proposal) => [proposal.index, proposal]));
  await prisma.$transaction(async (tx) => {
    // Earlier days' treasury share is already collateral on Polygon; it rides on today's lines too.
    const carry = await claimCarry(tx, round.id, "live");
    const total = lamportsToUsdc(stake, usd) + carry;
    const dollars = lines.map((line) => (stake > 0n ? (total * BigInt(line.stakeLamports.toString())) / stake : 0n));
    if (dollars.length > 0) dollars[0] += total - dollars.reduce((sum, value) => sum + value, 0n);
    await tx.bet.createMany({
      data: lines.map((line, slot) => {
        const lamports = BigInt(line.stakeLamports.toString());
        const proposal = byIndex.get(line.proposalIndex);
        return {
          roundId: round.id,
          proposalIndex: line.proposalIndex,
          crowd: proposal?.crowd ?? 0,
          stakeShare: Number(lamports) / Number(stake),
          stakeLamports: lamports.toString(),
          stakeUsdc: dollars[slot].toString(),
          entryPrice: proposal?.price ?? 0.5,
        };
      }),
    });
    await tx.execution.create({ data: { roundId: round.id, mode: "live", stage: "funding" } });
    await tx.round.update({
      where: { id: round.id },
      data: { status: "executed", solUsd: usd, stakeLamports: stake.toString(), stakeUsdc: total.toString(), carryInUsdc: carry.toString() },
    });
  });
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
  solUsd: currentSolUsd,
  fetchPrices,
  collateralBalance,
  positionBalance,
  ownFills,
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

/** A line whose order was sent but not yet confirmed. Exported so grading knows to leave it for the wallet check. */
export const PLACING = "placing";
/** A line that sent an order waits this long on the trades feed before it may be sent again, so a fill that's still matching isn't bought twice. */
const PLACING_RECHECK_MS = 10 * 60_000;

/**
 * Collateral already spoken for by other live rounds. A round's unspent budget
 * and any winnings it has redeemed but not yet sent out stay in the wallet
 * until they're withdrawn or carried, so no other round's budget may use them.
 * Carry no later round has claimed yet is reserved as well.
 */
async function reservedByOtherRounds(roundId: number): Promise<bigint> {
  const others = await prisma.execution.findMany({
    where: { mode: "live", stage: { not: "distributed" }, roundId: { not: roundId } },
    include: { round: { include: { bets: true } } },
  });
  let reserved = 0n;
  for (const other of others) {
    // Carry a round has claimed but not yet budgeted is already in the wallet and is its money, not anyone else's.
    if (other.budgetUsdc === null) reserved += BigInt(other.round.carryInUsdc);
    // A round whose leftovers a later round already claimed as carry budgets them itself.
    if (other.round.carriedIntoId !== null) continue;
    let winnings = 0n;
    for (const bet of other.round.bets) {
      // Winnings and refunds redeemed to collateral, or recorded as about to be.
      if (bet.redeemTx !== null && bet.status !== "lost" && bet.status !== "skipped") winnings += BigInt(bet.payoutUsdc);
    }
    // Once a round is withdrawing, its holders' share has been sent; what remains is its treasury share.
    const sent = other.stage === "withdrawing" ? BigInt(other.withdrawUsdc ?? "0") : 0n;
    reserved += BigInt(other.heldUsdc) + (winnings > sent ? winnings - sent : 0n);
  }
  const carried = await prisma.round.findMany({
    where: { id: { not: roundId }, carriedIntoId: null, NOT: { carryOutUsdc: "0" }, execution: { mode: "live", stage: "distributed" } },
    select: { carryOutUsdc: true },
  });
  for (const round of carried) reserved += BigInt(round.carryOutUsdc);
  return reserved;
}

/**
 * Spend the round's bridged stake on its book, one line at a time, each
 * shortly before its own game (see `fillDecision`): late news is priced in,
 * and a line the market turned on since the lock sits out with its stake held
 * for the withdrawal. Every round shares one Polygon wallet, so a round's
 * whole budget is reserved from the moment it's fixed, and each order
 * releases its share.
 */
async function placeOrders(execution: LiveExecution): Promise<void> {
  const { round } = execution;
  let budget = execution.budgetUsdc === null ? null : BigInt(execution.budgetUsdc);
  let held = BigInt(execution.heldUsdc);
  if (budget === null) {
    const expected = BigInt(round.stakeUsdc);
    const reserved = await reservedByOtherRounds(round.id);
    const balance = await io.collateralBalance();
    const available = balance > reserved ? balance - reserved : 0n;
    // Carried money is already in the wallet. The bridge swaps today's SOL at its own rate; anything
    // within half of the estimate has landed.
    const carry = BigInt(round.carryInUsdc);
    const bridged = available > carry ? available - carry : 0n;
    if (bridged * 2n < expected - carry) {
      // Say what the round is waiting for, so a day that never funds is visible rather than silently stuck.
      await prisma.execution.update({ where: { roundId: round.id }, data: { detail: "waiting for the bridge to deliver this day's stake" } });
      return;
    }
    budget = available < expected ? available : expected;
    held = budget;
    // Fixed once, so lines bought hours apart all split the same amount.
    await prisma.execution.update({ where: { roundId: round.id }, data: { budgetUsdc: budget.toString(), heldUsdc: held.toString() } });
    // Partly funded: each line's stake is what the wallet actually set aside for it, not the planned amount.
    if (budget < expected) {
      for (const bet of round.bets) {
        await prisma.bet.update({ where: { id: bet.id }, data: { stakeUsdc: betAmount(budget, bet).toString() } });
      }
    }
  }

  const now = Date.now();
  const lines = round.bets.flatMap((bet) => {
    const proposal = round.proposals.find((item) => item.index === bet.proposalIndex);
    return proposal && bet.status === "pending" && (bet.orderId === null || bet.orderId === PLACING) ? [{ bet, proposal }] : [];
  });
  const due = lines.filter(({ proposal }) => now >= proposal.gameStart.getTime() - ORDER_LEAD_MINUTES * 60_000 && now < proposal.gameStart.getTime());
  const prices = due.length > 0 ? await io.fetchPrices(due.map(({ proposal }) => proposal.conditionId)).catch(() => new Map<string, number[]>()) : new Map<string, number[]>();

  let waiting = false;
  let failure: unknown = null;
  for (const { bet, proposal } of lines) {
    const amount = betAmount(budget, bet);
    if (bet.orderId === PLACING) {
      // An order was sent but its reply was lost. Shares show once they settle on chain; the trades feed shows the match sooner.
      const shares = await io.positionBalance(proposal.tokenId);
      const fills = shares > 0n ? 1 : await io.ownFills(proposal.conditionId, proposal.tokenId);
      // The feed can't be read: don't guess, and don't send a second order.
      if (fills === null) {
        waiting = true;
        continue;
      }
      if (fills > 0) {
        held -= amount;
        await prisma.$transaction([
          prisma.bet.update({ where: { id: bet.id }, data: { orderId: "recovered" } }),
          prisma.execution.update({ where: { roundId: round.id }, data: { heldUsdc: held.toString() } }),
        ]);
        continue;
      }
      // Nothing matched yet. Give the feed time to show a match before the line can be sent again.
      if (bet.placedAt !== null && Date.now() - bet.placedAt.getTime() < PLACING_RECHECK_MS) {
        waiting = true;
        continue;
      }
    }
    // A game whose kickoff was inside the buffer when the picks closed never gets a bet. The chain's book still holds
    // its votes (the program needs the tally to sum to the room's total), so the line sits out here instead: nothing is
    // bought, and its stake goes back to the treasury for the next day, the same as any line that sits out.
    if (proposal.gameStart.getTime() < round.endTs.getTime() + MIN_START_AFTER_LOCK_MINUTES * 60_000) {
      await prisma.bet.update({ where: { id: bet.id }, data: { orderId: "too_close", status: "skipped", payoutUsdc: amount.toString() } });
      continue;
    }
    const price = prices.get(proposal.conditionId)?.[proposal.outcomeIndex] ?? null;
    const decision = fillDecision({ now, gameStart: proposal.gameStart.getTime(), lockPrice: proposal.price, price });
    if (decision.action === "wait") {
      waiting = true;
      continue;
    }
    if (decision.action === "skip") {
      // Never bought, so its share of the budget stays held and rides back with the withdrawal.
      await prisma.bet.update({ where: { id: bet.id }, data: { orderId: decision.reason, status: "skipped", payoutUsdc: amount.toString() } });
      continue;
    }
    await prisma.bet.update({ where: { id: bet.id }, data: { orderId: PLACING, placedAt: new Date() } });
    try {
      const order = await io.placeOutcomeBuy({
        conditionId: proposal.conditionId,
        tokenId: proposal.tokenId,
        negRisk: proposal.negRisk,
        usdcAmount: Number(amount) / 1e6,
        limitPrice: decision.limit,
      });
      held -= amount;
      await prisma.$transaction([
        prisma.bet.update({ where: { id: bet.id }, data: { orderId: order.orderId, entryPrice: price ?? bet.entryPrice } }),
        prisma.execution.update({ where: { roundId: round.id }, data: { heldUsdc: held.toString() } }),
      ]);
    } catch (error) {
      if (error instanceof OrderKilledError) {
        // Fill-or-kill and refused, so nothing was spent: try again next tick until the game starts.
        await prisma.bet.update({ where: { id: bet.id }, data: { orderId: null } });
      }
      // Any other error may have matched before it failed (a timeout after the market accepted the order,
      // or a lost database write). The line stays marked as placing, so the next tick checks the wallet's
      // shares before it buys again.
      waiting = true;
      failure ??= error;
    }
  }

  if (!waiting) await prisma.execution.update({ where: { roundId: round.id }, data: { stage: "ordered" } });
  if (failure) throw failure;
}

/**
 * After every line resolves, redeem the round's shares and send the holders'
 * share of the winnings back to Solana. Everything else (the treasury's 10%,
 * pushes, and unspent budget) stays on Polygon for a later day. Only one round
 * withdraws at a time, so each arrival on Solana is unambiguous.
 */
async function redeemAndWithdraw(execution: LiveExecution): Promise<void> {
  const { round } = execution;
  if (round.bets.some((bet) => bet.status === "pending")) return;
  // A signed transfer counts as in flight until its round is distributed, even if the receipt wait failed and the stage never moved on.
  const busy = await prisma.execution.count({
    where: { mode: "live", roundId: { not: round.id }, stage: { not: "distributed" }, withdrawRaw: { not: null } },
  });
  if (busy > 0) return;

  if (execution.withdrawRaw === null) {
    let winnings = 0n;
    let refunds = 0n;
    for (const bet of round.bets) {
      if (!bet.orderId || bet.status === "skipped") continue;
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
      if (bet.status === "won") winnings += value;
      else refunds += value;
    }

    // Holders get 90% of what winning lines redeemed. The rest, pushes, and the unspent budget stay
    // on Polygon as the treasury's share and ride on a later day's bet.
    const amount = (winnings * HOLDER_SHARE_BPS) / 10_000n;
    const carry = winnings - amount + refunds + BigInt(execution.heldUsdc);
    await prisma.round.update({ where: { id: round.id }, data: { carryOutUsdc: carry.toString() } });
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

  let sent: "mined" | "stale";
  try {
    sent = await io.sendSigned(execution.withdrawRaw as `0x${string}`, execution.withdrawTx as `0x${string}`);
  } catch (error) {
    if (!(error instanceof TransferReverted)) throw error;
    // The transfer reverted on chain, so no money moved. Sign it again with a fresh nonce on the next tick.
    await prisma.execution.update({
      where: { roundId: round.id },
      data: { withdrawTx: null, withdrawRaw: null, detail: "withdrawal reverted on chain; signing it again" },
    });
    return;
  }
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
    // The deposit address is reused every day, so only transfers for this round's exact amount count.
    const transfers = (await io.bridgeStatus(execution.withdrawTo)).filter((transfer) => transfer.fromAmountBaseUnit === execution.withdrawUsdc);
    if (transfers.some((transfer) => transfer.status === "FAILED")) {
      await prisma.execution.update({ where: { roundId: round.id }, data: { detail: `bridge transfer of ${execution.withdrawUsdc} failed; needs attention` } });
      return;
    }
    if (transfers.some((transfer) => BRIDGE_IN_FLIGHT.has(transfer.status ?? ""))) return;
    if (!transfers.some((transfer) => transfer.status === "COMPLETED")) return;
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
