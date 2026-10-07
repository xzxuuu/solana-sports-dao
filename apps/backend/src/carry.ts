import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { config } from "./config";

/**
 * Hand every settled day's treasury share (its 10% of winnings, plus refunds)
 * to the round that's closing, so it rides on that round's bet. Each day's
 * carry is picked up exactly once. In live mode a day's carry only counts once
 * its round has withdrawn, because until then it isn't free collateral yet.
 */
function readyWhere(roundId: number, mode: "paper" | "live"): Prisma.RoundWhereInput {
  return {
    id: { not: roundId },
    carriedIntoId: null,
    NOT: { carryOutUsdc: "0" },
    ...(mode === "live" ? { execution: { stage: { in: ["withdrawing", "distributed"] } } } : { status: "settled" }),
  };
}

/** What the next round to close would pick up right now, without claiming it. */
export async function pendingCarry(roundId: number): Promise<bigint> {
  const ready = await prisma.round.findMany({ where: readyWhere(roundId, config.executionMode === "live" ? "live" : "paper"), select: { carryOutUsdc: true } });
  return ready.reduce((sum, round) => sum + BigInt(round.carryOutUsdc), 0n);
}

export async function claimCarry(tx: Prisma.TransactionClient, roundId: number, mode: "paper" | "live"): Promise<bigint> {
  const ready = await tx.round.findMany({ where: readyWhere(roundId, mode), select: { id: true, carryOutUsdc: true } });
  if (ready.length === 0) return 0n;
  await tx.round.updateMany({ where: { id: { in: ready.map((round) => round.id) } }, data: { carriedIntoId: roundId } });
  return ready.reduce((sum, round) => sum + BigInt(round.carryOutUsdc), 0n);
}
