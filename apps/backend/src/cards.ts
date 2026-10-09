import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";
import type { Prisma, Proposal } from "@prisma/client";
import { ballotMessage, nameMessage, readMessage, type Allocations } from "@dao-bet/shared";
import { prisma } from "./db";
import { config } from "./config";
import { isPubkey } from "./distribution";

/** A signature is good for this long, so an old one can't be replayed later. */
const SIGNATURE_WINDOW_MS = 10 * 60 * 1000;
/** Reads are signed once a day and reused, so they stay valid longer. */
const READ_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Practice-season voters are anonymous browser ids; everyone else is a Solana wallet. */
export function isPracticeVoter(value: string): boolean {
  return /^test:[a-zA-Z0-9-]{8,80}$/.test(value);
}

export function isVoterId(value: string): boolean {
  return isPracticeVoter(value) || isPubkey(value);
}

export type CardLine = { index: number; percent: number };

/** Check a card against the slate. Returns its non-zero lines, or what's wrong with it. */
export function parseCard(raw: unknown, proposals: Pick<Proposal, "index" | "game">[]): CardLine[] | string {
  const allocations = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const byIndex = new Map(proposals.map((proposal) => [proposal.index, proposal]));
  const lines = Object.entries(allocations)
    .map(([index, percent]) => ({ index: Number(index), percent: Number(percent) }))
    .filter((line) => line.percent !== 0);
  // A stale page can still hold a game that has since left the board; say so rather than blaming the number.
  if (lines.some((line) => !byIndex.has(line.index))) return "A game on your card is no longer open for picks. Refresh and pick again.";
  if (lines.some((line) => !Number.isInteger(line.percent) || line.percent < 0 || line.percent > 100)) {
    return "Each pick needs a whole number from 0 to 100.";
  }
  const games = lines.map((line) => byIndex.get(line.index)!.game);
  if (new Set(games).size !== games.length) return "Pick one side per game.";
  if (lines.reduce((sum, line) => sum + line.percent, 0) !== 100) return "Your points have to add up to exactly 100.";
  return lines.sort((a, b) => a.index - b.index);
}

export function linesToAllocations(lines: CardLine[]): Allocations {
  return Object.fromEntries(lines.map((line) => [String(line.index), line.percent]));
}

/**
 * Check a wallet's signature over `message`, signed no more than ten minutes
 * from now. Returns the signing time, or what's wrong.
 */
export function verifySigned(
  wallet: string,
  message: string,
  signedAt: unknown,
  signature: unknown,
  windowMs = SIGNATURE_WINDOW_MS,
): Date | string {
  if (typeof signedAt !== "string" || typeof signature !== "string") return "Sign the card with your wallet.";
  const at = new Date(signedAt);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== signedAt) return "That signature has a bad timestamp.";
  if (Math.abs(Date.now() - at.getTime()) > windowMs) return "That signature is too old. Sign again.";
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(Buffer.from(signature, "base64"));
  } catch {
    return "That signature isn't readable.";
  }
  const ok =
    bytes.length === 64 &&
    ed25519.verify(bytes, new TextEncoder().encode(message), new PublicKey(wallet).toBytes());
  return ok ? at : "That signature doesn't match this wallet.";
}

/** Whether a site named in a signed message is one we serve. Signatures are only honored for those. */
export function isOurSite(site: unknown): site is string {
  return typeof site === "string" && config.siteHosts.includes(site);
}

/** Check a wallet's signed card. Returns the signing time and the exact message, or what's wrong. */
export function verifyCard(
  wallet: string,
  roundId: number,
  lines: CardLine[],
  signedAt: unknown,
  signature: unknown,
  site: unknown,
): { at: Date; message: string; signature: string } | string {
  if (typeof signedAt !== "string") return "Sign the card with your wallet.";
  if (!isOurSite(site)) return "Sign the card on the Lockroom site.";
  const message = ballotMessage({ roundId, allocations: linesToAllocations(lines), signedAt, site });
  const at = verifySigned(wallet, message, signedAt, signature);
  return typeof at === "string" ? at : { at, message, signature: String(signature) };
}

/**
 * Whether a request may see this wallet's open picks: the wallet signed a read
 * within the last day on one of our sites. Practice ids are bearer secrets for their browser, so they pass.
 */
export function mayReadPicks(voter: string, signedAt: unknown, signature: unknown, site: unknown): boolean {
  if (!isPubkey(voter)) return true;
  if (!isOurSite(site)) return false;
  return verifySigned(voter, readMessage({ voter, signedAt: String(signedAt), site }), signedAt, signature, READ_WINDOW_MS) instanceof Date;
}

export function verifyName(wallet: string, name: string, signedAt: unknown, signature: unknown, site: unknown) {
  if (typeof signedAt !== "string") return verifySigned(wallet, "", signedAt, signature);
  if (!isOurSite(site)) return "Sign the name on the Lockroom site.";
  return verifySigned(wallet, nameMessage({ name, signedAt, site }), signedAt, signature);
}

/**
 * Re-average the crowd for a round: each side's share of everyone's points,
 * with every card weighted by its snapshot balance (or 1 in practice season).
 */
export async function recountCrowd(tx: Prisma.TransactionClient, roundId: number, proposals: Pick<Proposal, "id" | "index" | "crowd">[]) {
  const tally = await exactTally(tx, roundId);
  const total = Number(tally.totalWeight) * 100;
  for (const proposal of proposals) {
    const crowd = total === 0 ? 0 : (Number(tally.votes.get(proposal.index) ?? 0n) / total) * 100;
    if (crowd !== proposal.crowd) await tx.proposal.update({ where: { id: proposal.id }, data: { crowd } });
  }
}

/**
 * The round's tally in integers, exactly as `record_tally` posts it: per
 * proposal, the sum of card weight times points, and the sum of weights.
 */
export async function exactTally(db: Prisma.TransactionClient, roundId: number): Promise<{ votes: Map<number, bigint>; totalWeight: bigint }> {
  const [lines, cards] = await Promise.all([
    db.paperVote.findMany({ where: { roundId } }),
    db.card.findMany({ where: { roundId }, select: { voter: true, weight: true } }),
  ]);
  const weightOf = new Map(cards.map((card) => [card.voter, BigInt(card.weight)]));
  const votes = new Map<number, bigint>();
  const voters = new Set<string>();
  for (const line of lines) {
    const weight = weightOf.get(line.voter) ?? 1n;
    votes.set(line.proposalIndex, (votes.get(line.proposalIndex) ?? 0n) + weight * BigInt(line.percent));
    voters.add(line.voter);
  }
  let totalWeight = 0n;
  for (const voter of voters) totalWeight += weightOf.get(voter) ?? 1n;
  return { votes, totalWeight };
}

/** A wallet's weight for a round (its lowest balance across the checks so far), or null if it has none. */
export async function snapshotWeight(roundId: number, wallet: string): Promise<bigint | null> {
  const holder = await prisma.holderSnapshot.findUnique({ where: { roundId_wallet: { roundId, wallet } } });
  const amount = holder ? BigInt(holder.amount) : 0n;
  return amount > 0n ? amount : null;
}
