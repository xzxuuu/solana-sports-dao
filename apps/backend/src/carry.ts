import type { Prisma } from "@prisma/client";

/**
 * Hand every settled day's treasury share (its 10% of winnings, plus refunds)
 * to the round that's closing, so it rides on that round's bet. Each day's
 * carry is picked up exactly once. In live mode a day's carry only counts once
 * its round has withdrawn, because until then it isn't free collateral yet.
 */
export async function claimCarry(tx: Prisma.TransactionClient, roundId: number, mode: "paper" | "live"): Promise<bigint> {
  const ready = await tx.round.findMany({
    where: {
      id: { not: roundId },
      carriedIntoId: null,
      NOT: { carryOutUsdc: "0" },
      ...(mode === "live" ? { execution: { stage: { in: ["withdrawing", "distributed"] } } } : { status: "settled" }),
    },
    select: { id: true, carryOutUsdc: true },
  });
  if (ready.length === 0) return 0n;
  await tx.round.updateMany({ where: { id: { in: ready.map((round) => round.id) } }, data: { carriedIntoId: roundId } });
  return ready.reduce((sum, round) => sum + BigInt(round.carryOutUsdc), 0n);
}
