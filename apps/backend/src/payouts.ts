import { sharpScore } from "@dao-bet/shared";
import { prisma } from "./db";
import { distributionTree, isPubkey, type Distribution, type PickerWeight } from "./distribution";

/**
 * The claim tree for one round's payout: 90% to holders by snapshot balance,
 * 10% to that day's wallet pickers by balance times card score. The keeper
 * publishes its root and the API serves proofs from it, so both build it here.
 */
export async function roundDistribution(roundId: number, payout: bigint): Promise<Distribution | null> {
  const [holders, cards, lines, proposals] = await Promise.all([
    prisma.holderSnapshot.findMany({ where: { roundId } }),
    prisma.card.findMany({ where: { roundId } }),
    prisma.paperVote.findMany({ where: { roundId } }),
    prisma.proposal.findMany({ where: { roundId }, select: { index: true, price: true, result: true } }),
  ]);
  const byIndex = new Map(proposals.map((proposal) => [proposal.index, proposal]));
  const pickers: PickerWeight[] = cards.flatMap((card) => {
    if (!isPubkey(card.voter)) return [];
    const score = sharpScore(
      lines
        .filter((line) => line.voter === card.voter)
        .map((line) => ({ percent: line.percent, price: byIndex.get(line.proposalIndex)?.price ?? 0, result: byIndex.get(line.proposalIndex)?.result ?? null })),
    );
    return score > 0n ? [{ wallet: card.voter, weight: BigInt(card.weight) * score }] : [];
  });
  return distributionTree(holders, payout, pickers);
}
