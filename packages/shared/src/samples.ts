import { sha256 } from "@noble/hashes/sha256";

/** Unannounced balance checks per round, on top of the ones at the open and the close. */
export const RANDOM_SAMPLES = 12;

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, "");
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The public commitment to a round's sample seed, published when the form opens. */
export function sampleCommit(seedHex: string): string {
  return bytesToHex(sha256(hexToBytes(seedHex)));
}

/**
 * When a round's random balance checks happen, derived from its secret seed.
 * The commitment is public from the open and the seed is revealed after the
 * close, so anyone can confirm the times weren't picked after the fact.
 * Times fall strictly inside (start, end) and come back sorted.
 */
export function sampleTimes(seedHex: string, startMs: number, endMs: number, count = RANDOM_SAMPLES): number[] {
  const seed = hexToBytes(seedHex);
  const span = endMs - startMs;
  if (span <= 2) return [];
  const times: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const input = new Uint8Array(seed.length + 4);
    input.set(seed, 0);
    new DataView(input.buffer).setUint32(seed.length, index);
    const digest = sha256(input);
    // The first 48 bits of the hash: exact in a JS number and plenty for a day-long window.
    let draw = 0;
    for (let byte = 0; byte < 6; byte += 1) draw = draw * 256 + digest[byte];
    times.push(startMs + 1 + (draw % (span - 1)));
  }
  return times.sort((a, b) => a - b);
}

/**
 * A wallet's weight for a round is the smallest balance it showed at any
 * check: buying just before a check and selling just after earns nothing,
 * because every other check sees the dip.
 */
export function lowestBalance(previous: bigint | null, current: bigint): bigint {
  return previous === null || current < previous ? current : previous;
}
