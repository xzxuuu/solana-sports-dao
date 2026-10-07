import { sha256 } from "@noble/hashes/sha256";
import type { Allocations, SideResult } from "./types";

export type SignedCard = { voter: string; message: string; signature: string };

/**
 * The commitment `record_tally` stores on chain: SHA-256 over every signed card,
 * sorted by wallet, each as `wallet\nmessage\nsignature\n`. Anyone holding the
 * published cards can recompute it.
 */
export function cardsDigest(cards: SignedCard[]): Uint8Array {
  const text = [...cards]
    .sort((a, b) => (a.voter < b.voter ? -1 : a.voter > b.voter ? 1 : 0))
    .map((card) => `${card.voter}\n${card.message}\n${card.signature}\n`)
    .join("");
  return sha256(new TextEncoder().encode(text));
}

/**
 * The exact text a wallet signs to file a card. Picks are sorted by proposal
 * index so the same card always produces the same message, and the timestamp
 * lets a newer card replace an older one but never the reverse.
 */
export function ballotMessage(input: { roundId: number; allocations: Allocations; signedAt: string }): string {
  const picks = Object.entries(input.allocations)
    .map(([index, points]) => [Number(index), points] as const)
    .filter(([, points]) => points > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([index, points]) => `${index}=${points}`)
    .join(",");
  return ["Lockroom card", `Round: ${input.roundId}`, `Picks: ${picks}`, `Signed: ${input.signedAt}`].join("\n");
}

/** The text a wallet signs to change its leaderboard name. */
export function nameMessage(input: { name: string; signedAt: string }): string {
  return ["Lockroom name", `Name: ${input.name}`, `Signed: ${input.signedAt}`].join("\n");
}

/** Share of every payout that goes to that day's pickers instead of all holders. */
export const SHARP_POT_BPS = 1_000n;

/**
 * How well one card did, for the sharp pot: points on every side that won,
 * times the odds at the close. Losers and pushes add nothing. Scaled by 1e6
 * and kept linear so splitting a bag across wallets can't earn more.
 */
export function sharpScore(picks: { percent: number; price: number; result: SideResult | null }[]): bigint {
  let score = 0n;
  for (const pick of picks) {
    if (pick.result !== "won" || pick.percent <= 0 || !(pick.price > 0)) continue;
    score += BigInt(Math.round((pick.percent / pick.price) * 1_000_000));
  }
  return score;
}
