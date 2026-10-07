import type { BetStatus } from "./types";

/**
 * Where a day's returns go.
 *
 * What winning lines pay back is split: HOLDER_SHARE_BPS goes to every holder
 * by weight (pickers are holders too, so they share in it like everyone else),
 * and the rest goes back to the treasury and rides on a following day's bet.
 * Money that comes back without a win (a pushed game, or a line that sat out
 * and was never bought) isn't a win, so all of it goes back to the treasury.
 */
export const HOLDER_SHARE_BPS = 9_000n;

/** Amounts are USDC base units. `payoutUsdc` is what the line paid back. */
export function splitReturns(lines: { status: BetStatus; payoutUsdc: string | bigint }[]): { holders: bigint; treasury: bigint } {
  let holders = 0n;
  let treasury = 0n;
  for (const line of lines) {
    const back = BigInt(line.payoutUsdc);
    if (line.status === "won") {
      const share = (back * HOLDER_SHARE_BPS) / 10_000n;
      holders += share;
      treasury += back - share;
    } else if (line.status === "void" || line.status === "skipped") {
      treasury += back;
    }
  }
  return { holders, treasury };
}
