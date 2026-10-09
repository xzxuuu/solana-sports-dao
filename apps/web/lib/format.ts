export const LIVE = process.env.NEXT_PUBLIC_EXECUTION_MODE === "live";

/** USDC base units (6 decimals) → dollars. */
export function usdc(units: string | bigint): number {
  return Number(units) / 1_000_000;
}

export function sol(lamports: string): number {
  return Number(lamports) / 1_000_000_000;
}

export function money(dollars: number, options: { cents?: boolean; sign?: boolean } = {}): string {
  const cents = options.cents ?? Math.abs(dollars) < 100;
  const text = Math.abs(dollars).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
  if (dollars < 0) return `−${text}`;
  return options.sign && dollars > 0 ? `+${text}` : text;
}

export function signed(value: number, digits = 1): string {
  const text = Math.abs(value).toFixed(digits);
  if (value > 0) return `+${text}`;
  if (value < 0) return `−${text}`;
  return text;
}

/** Market price → what a dollar returns if this side wins. */
export function multiplier(price: number): string {
  return `${(1 / Math.max(price, 0.01)).toFixed(price > 0.5 ? 2 : 1)}×`;
}

export function chance(price: number): string {
  return `${Math.round(price * 100)}%`;
}

export function kickoff(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const days = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  return `${date.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** How a pick feels, by the points on it. */
export function conviction(points: number): string {
  if (points <= 0) return "Skip";
  if (points < 20) return "Hunch";
  if (points < 40) return "Like it";
  if (points < 65) return "Strong";
  if (points < 100) return "Lock";
  return "All in";
}

/** Sportsbook-style odds for a price: 0.64 → "−178", 0.25 → "+300". */
export function americanOdds(price: number): string {
  const p = Math.min(0.99, Math.max(0.01, price));
  if (p >= 0.5) return `−${Math.round((p / (1 - p)) * 100)}`;
  return `+${Math.round(((1 - p) / p) * 100)}`;
}

/** How far a price moved, in cents: "▲3¢", "▼5¢", or "" when it hasn't moved a full cent. */
export function priceMove(now: number, then: number): string {
  const cents = Math.round((now - then) * 100);
  if (cents === 0) return "";
  return `${cents > 0 ? "▲" : "▼"}${Math.abs(cents)}¢`;
}

/** What an open round's close will bet, in dollars: today's fees plus earlier days' treasury share. */
export function openPotUsd(round: { dailyFeeLamports: string; solUsd: number; carryUsdc: string }): number {
  return sol(round.dailyFeeLamports) * round.solUsd + usdc(round.carryUsdc);
}

/** Short dollar amounts for volume: $940, $72k, $1.3M. */
export function compactMoney(dollars: number): string {
  if (dollars >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(1)}M`;
  if (dollars >= 10_000) return `$${Math.round(dollars / 1000)}k`;
  if (dollars >= 1000) return `$${(dollars / 1000).toFixed(1)}k`;
  return `$${Math.round(dollars)}`;
}

/**
 * A settled day's result on the same basis as the Results tiles: every bet's
 * return, refunds and pushes included, against what each bet staked. Bets
 * still pending don't count yet.
 */
export function dayNet(bets: { status: string; stakeUsdc: string; payoutUsdc: string }[]): number {
  return bets.reduce((sum, bet) => (bet.status === "pending" ? sum : sum + usdc(bet.payoutUsdc) - usdc(bet.stakeUsdc)), 0);
}
