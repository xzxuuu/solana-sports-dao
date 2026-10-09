import type { TreasuryDay } from "@dao-bet/shared";
import { usdc } from "./format";

export type DayRow = { day: TreasuryDay; stake: number; back: number; net: number; open: boolean };

/**
 * One row per day, oldest first, with the running net. A day counts as open
 * while it's today's or has lines still in play, and open days aren't netted
 * until every line grades.
 */
export function dayRows(days: TreasuryDay[]): DayRow[] {
  let running = 0;
  return days.map((day) => {
    const open = day.status === "open" || day.pending > 0;
    const stake = usdc(day.stakeUsdc);
    const back = open ? 0 : usdc(day.returnedUsdc);
    if (!open) running += back - stake;
    return { day, stake, back, net: running, open };
  });
}
