import { prisma } from "./db";
import { distributionTree, type Distribution } from "./distribution";

/**
 * The claim tree for one round's holder payout, by each wallet's weight for
 * the day. The keeper publishes its root and the API serves proofs from it,
 * so both build it here.
 */
export async function roundDistribution(roundId: number, payout: bigint): Promise<Distribution | null> {
  const holders = await prisma.holderSnapshot.findMany({ where: { roundId } });
  return distributionTree(holders, payout);
}
