import { sha256 } from "@noble/hashes/sha256";
import type { Allocations } from "./types";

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
export function ballotMessage(input: { roundId: number; allocations: Allocations; signedAt: string; site: string }): string {
  const picks = Object.entries(input.allocations)
    .map(([index, points]) => [Number(index), points] as const)
    .filter(([, points]) => points > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([index, points]) => `${index}=${points}`)
    .join(",");
  return ["Lockroom card", `Site: ${input.site}`, `Round: ${input.roundId}`, `Picks: ${picks}`, `Signed: ${input.signedAt}`].join("\n");
}

/**
 * The text a wallet signs to read its own open picks. Valid for a day, so it's
 * signed once per day. It names the site it was signed on, so the wallet shows
 * which site is asking, and the server only honors sites it was told about.
 */
export function readMessage(input: { voter: string; signedAt: string; site: string }): string {
  return ["Lockroom picks", `Site: ${input.site}`, `Wallet: ${input.voter}`, `Signed: ${input.signedAt}`].join("\n");
}

/** The text a wallet signs to change its leaderboard name. It names the site, like the others. */
export function nameMessage(input: { name: string; signedAt: string; site: string }): string {
  return ["Lockroom name", `Site: ${input.site}`, `Name: ${input.name}`, `Signed: ${input.signedAt}`].join("\n");
}
