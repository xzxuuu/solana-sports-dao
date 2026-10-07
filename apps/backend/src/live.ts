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
import type { Proposal, Round } from "@prisma/client";
import { cardsDigest } from "@dao-bet/shared";
import { prisma } from "./db";
import { config } from "./config";
import { exactTally } from "./cards";
import { roundDistribution } from "./payouts";
import { lamportsToUsdc, solUsd } from "./prices";
import { createWithdrawAddresses, bridgeStatus } from "./polymarket/bridge";
import { placeOutcomeBuy } from "./polymarket/clob";
import { collateralBalance, sendCollateral } from "./polymarket/polygon";
import { redeemWinningShares } from "./polymarket/redeem";
import { openHolderSnapshot, takeClosingCheck, takeDueChecks } from "./holders";
import { readGovernanceBalances, snapshotTree } from "./solana/snapshot";
import {
  createOnChainProposals,
  depositCreatorSurplus,
  distributeOnChain,
  executeOnChainBook,
  fetchOnChainRound,
  openOnChainRound,
  recordTallyOnChain,
  setSnapshotRootOnChain,
  unassignedDividendUsdc,
} from "./solana/treasury";

export async function syncLiveRound(roundId: number): Promise<void> {
  if (!(await fetchOnChainRound(roundId))) await openOnChainRound(roundId);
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

export async function liveFollowUp(): Promise<void> {
  await depositCreatorSurplus().catch((error: unknown) => console.warn("creator fee sweep skipped", error));
  const executions = await prisma.execution.findMany({
    where: { mode: "live", stage: { not: "distributed" } },
    include: { round: { include: { bets: true, proposals: true, holders: true } } },
    orderBy: { roundId: "asc" },
  });
  for (const execution of executions) {
    const { round } = execution;
    if (execution.stage === "funding") await placeOrders(round);
    if (execution.stage === "ordered") await redeemAndWithdraw(round);
    if (execution.stage === "withdrawing") await distribute(round);
  }
}

type FullRound = Round & {
  bets: Awaited<ReturnType<typeof prisma.bet.findMany>>;
  proposals: Proposal[];
  holders: { wallet: string; amount: string }[];
};

/** Wait for the bridged stake, then spend it on the book in proportion to each line's share. */
async function placeOrders(round: FullRound): Promise<void> {
  const expected = BigInt(round.stakeUsdc);
  const available = await collateralBalance();
  // The bridge swaps SOL to collateral at its own rate; anything within half of the estimate has landed.
  if (available * 2n < expected) return;
  const budget = available < expected ? available : expected;
  for (const bet of round.bets) {
    if (bet.orderId) continue;
    const proposal = round.proposals.find((item) => item.index === bet.proposalIndex);
    if (!proposal) continue;
    const amount = Number((budget * BigInt(Math.round(bet.stakeShare * 1_000_000))) / 1_000_000n) / 1e6;
    const order = await placeOutcomeBuy({
      conditionId: proposal.conditionId,
      tokenId: proposal.tokenId,
      negRisk: proposal.negRisk,
      usdcAmount: amount,
    });
    await prisma.bet.update({ where: { id: bet.id }, data: { orderId: order.orderId } });
  }
  await prisma.execution.update({ where: { roundId: round.id }, data: { stage: "ordered" } });
}

/** After every line resolves: redeem winners and send the proceeds back to the Solana dividend vault. */
async function redeemAndWithdraw(round: FullRound): Promise<void> {
  if (round.bets.some((bet) => bet.status === "pending")) return;
  for (const bet of round.bets) {
    if (bet.status !== "won" || bet.redeemTx) continue;
    const proposal = round.proposals.find((item) => item.index === bet.proposalIndex);
    if (!proposal) continue;
    const tx = await redeemWinningShares(proposal);
    await prisma.bet.update({ where: { id: bet.id }, data: { redeemTx: tx } });
  }
  const balance = await collateralBalance();
  let detail = "nothing to withdraw";
  if (balance > 0n) {
    const withdraw = await createWithdrawAddresses({
      polygonWallet: config.polygonWallet as `0x${string}`,
      recipientAddr: config.dividendUsdcAccount,
    });
    const tx = await sendCollateral(withdraw.evm, balance);
    detail = `sent ${balance} to ${withdraw.evm} in ${tx}`;
  }
  await prisma.execution.update({ where: { roundId: round.id }, data: { stage: "withdrawing", detail } });
}

/** Once the withdrawal lands in the dividend vault, publish the claim root (or record the loss). */
async function distribute(round: FullRound): Promise<void> {
  const execution = await prisma.execution.findUnique({ where: { roundId: round.id } });
  const sent = /^sent (\d+) to (\S+)/.exec(execution?.detail ?? "");
  let payout = 0n;
  if (sent) {
    const transfers = await bridgeStatus(sent[2]);
    if (!transfers.some((transfer) => transfer.status === "COMPLETED")) return;
    payout = await unassignedDividendUsdc();
    if (payout === 0n) return;
  }
  const tree = await roundDistribution(round.id, payout);
  const signature = await distributeOnChain(round.id, tree ? payout : 0n, tree?.root ?? new Uint8Array(32));
  await prisma.$transaction([
    prisma.round.update({ where: { id: round.id }, data: { payoutUsdc: payout.toString() } }),
    prisma.execution.update({ where: { roundId: round.id }, data: { stage: "distributed", signature } }),
  ]);
}
