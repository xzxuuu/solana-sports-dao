/**
 * Who counts, and how much, for a round.
 *
 * Balances are checked when the form opens, at RANDOM_SAMPLES unannounced
 * moments during the day, and at the close. A wallet's weight (for its card
 * and its payout share) is the lowest balance it showed at any check. Buying
 * just before one check and selling right after does nothing, because every
 * other check sees the dip; the only way to count is to hold the whole day.
 *
 * The check times come from a secret seed. Its SHA-256 is public from the
 * open and the seed is revealed after the close, so anyone can confirm the
 * times were fixed in advance and not picked to catch someone.
 */
import { randomBytes } from "node:crypto";
import type { Prisma, Round } from "@prisma/client";
import { RANDOM_SAMPLES, lowestBalance, sampleCommit, sampleTimes } from "@dao-bet/shared";
import { prisma } from "./db";
import { isPracticeVoter, recountCrowd } from "./cards";

export type Balances = Map<string, bigint>;
export type ReadBalances = () => Promise<Balances | null>;

/** Checks a round gets in total: the opening one, the random ones, and the close. */
export const TOTAL_CHECKS = RANDOM_SAMPLES + 2;

/** The opening check. Only wallets holding now can count today. */
export async function openHolderSnapshot(roundId: number, balances: Balances): Promise<void> {
  const seed = randomBytes(32).toString("hex");
  await prisma.$transaction(async (tx) => {
    await lockRound(tx, roundId);
    await tx.holderSnapshot.deleteMany({ where: { roundId } });
    await tx.holderSnapshot.createMany({
      data: [...balances.entries()].filter(([, amount]) => amount > 0n).map(([wallet, amount]) => ({ roundId, wallet, amount: amount.toString() })),
    });
    await tx.round.update({ where: { id: roundId }, data: { sampleSeed: seed, sampleCommit: sampleCommit(seed), samplesTaken: 1 } });
  });
}

/** Random checks whose time has passed but haven't been applied yet. */
export function dueChecks(round: Pick<Round, "sampleSeed" | "samplesTaken" | "startTs" | "endTs">, now = Date.now()): number {
  if (!round.sampleSeed || round.samplesTaken === 0) return 0;
  const due = sampleTimes(round.sampleSeed, round.startTs.getTime(), round.endTs.getTime()).filter((time) => time <= now).length;
  return Math.max(0, Math.min(due, RANDOM_SAMPLES) - (round.samplesTaken - 1));
}

/**
 * Apply every random check that has come due. Called each tick, so a check
 * lands within a minute of its time. If the keeper was down, overdue checks
 * are applied the moment it's back.
 */
export async function takeDueChecks(roundId: number, read: ReadBalances, now = Date.now()): Promise<number> {
  const round = await prisma.round.findUnique({ where: { id: roundId } });
  if (!round || round.status !== "open") return 0;
  const due = dueChecks(round, now);
  if (due === 0) return 0;
  const balances = await read();
  if (!balances) return 0;
  await prisma.$transaction(async (tx) => {
    await lockRound(tx, roundId);
    await applyCheck(tx, roundId, balances);
    await tx.round.update({ where: { id: roundId }, data: { samplesTaken: { increment: due } } });
  });
  return due;
}

/** The closing check: any random checks still outstanding, then the close itself. Weights are final after this. */
export async function takeClosingCheck(roundId: number, read: ReadBalances): Promise<boolean> {
  const round = await prisma.round.findUnique({ where: { id: roundId } });
  if (!round?.sampleSeed || round.samplesTaken >= TOTAL_CHECKS) return false;
  const balances = await read();
  if (!balances) throw new Error(`round ${roundId}: balances unavailable for the closing check`);
  await prisma.$transaction(async (tx) => {
    await lockRound(tx, roundId);
    await applyCheck(tx, roundId, balances);
    await tx.round.update({ where: { id: roundId }, data: { samplesTaken: TOTAL_CHECKS } });
  });
  return true;
}

/** Lower every wallet's weight to its current balance where that's less, and re-weigh their cards. */
async function applyCheck(tx: Prisma.TransactionClient, roundId: number, balances: Balances): Promise<void> {
  const rows = await tx.holderSnapshot.findMany({ where: { roundId } });
  const weights = new Map<string, bigint>();
  for (const row of rows) {
    const next = lowestBalance(BigInt(row.amount), balances.get(row.wallet) ?? 0n);
    weights.set(row.wallet, next);
    if (next.toString() !== row.amount) {
      await tx.holderSnapshot.update({ where: { id: row.id }, data: { amount: next.toString() } });
    }
  }
  const cards = await tx.card.findMany({ where: { roundId } });
  let changed = false;
  for (const card of cards) {
    if (isPracticeVoter(card.voter)) continue;
    const weight = (weights.get(card.voter) ?? 0n).toString();
    if (weight !== card.weight) {
      await tx.card.update({ where: { id: card.id }, data: { weight } });
      changed = true;
    }
  }
  if (changed) {
    const proposals = await tx.proposal.findMany({ where: { roundId }, select: { id: true, index: true, crowd: true } });
    await recountCrowd(tx, roundId, proposals);
  }
}

/** The per-round lock cards and the close also take, so a check never interleaves with either. */
function lockRound(tx: Prisma.TransactionClient, roundId: number) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(${BigInt(roundId)})`;
}

/** What anyone needs to audit a round's checks. The seed and times stay hidden until the form locks. */
export async function snapshotAudit(roundId: number) {
  const round = await prisma.round.findUnique({ where: { id: roundId }, include: { holders: { orderBy: { wallet: "asc" } } } });
  if (!round) return null;
  const revealed = round.status !== "open" && Boolean(round.sampleSeed);
  return {
    roundId,
    commit: round.sampleCommit || null,
    checksTaken: round.samplesTaken,
    checksTotal: round.sampleCommit ? TOTAL_CHECKS : 0,
    seed: revealed ? round.sampleSeed : null,
    times: revealed ? sampleTimes(round.sampleSeed, round.startTs.getTime(), round.endTs.getTime()).map((time) => new Date(time).toISOString()) : null,
    holders: round.status === "open" ? null : round.holders.map((holder) => ({ wallet: holder.wallet, weight: holder.amount })),
  };
}
