/**
 * When and at what price each line of the day's book gets bought.
 *
 * The room's picks lock once a day, but the slate runs for the 24 hours after
 * that, so news can land between the lock and a game: an injury, a scratched
 * starter, a lineup change. Buying at the lock would bake that risk in. So the
 * stake is set aside at the lock and each line is bought shortly before its own
 * game, at the price then, after news is priced in. If the market has turned
 * against a line since the lock, the room picked it on old information and the
 * line sits out: its stake comes back instead of being spent.
 */

/** Each line is bought this long before its own game starts. */
export const ORDER_LEAD_MINUTES = 20;
/**
 * A game has to start this long after the lock to be bet at all. The close runs
 * on a one-minute tick, so a game starting right at the lock could already be
 * under way by the time the book is built, and its line would be dropped.
 */
export const MIN_START_AFTER_LOCK_MINUTES = 15;

/** Whether a game starting at `gameStart` can still take the book that closes at `lock` (both in ms). */
export function canBeBet(gameStart: number, lock: number): boolean {
  return gameStart - lock >= MIN_START_AFTER_LOCK_MINUTES * 60_000;
}
/** A line sits out if its price fell more than this since the lock (in price, so 0.08 is 8¢)... */
export const MAX_PRICE_DROP = 0.08;
/** ...or more than this share of its lock price, so a 20¢ longshot falling to 14¢ also counts. */
export const MAX_PRICE_DROP_SHARE = 0.25;
/** The most a market order may pay over the current price before it's killed instead of filled. */
export const MAX_SLIPPAGE = 0.02;

export type FillDecision =
  | { action: "wait" }
  | { action: "buy"; limit: number }
  | { action: "skip"; reason: "moved" | "missed" };

/** The biggest fall from the lock price a line can take and still be bought. */
export function priceDropAllowance(lockPrice: number): number {
  return Math.min(MAX_PRICE_DROP, lockPrice * MAX_PRICE_DROP_SHARE);
}

/**
 * What to do with one line right now. `price` is the side's current price, or
 * null if it couldn't be read (then it waits, unless the game has started).
 */
export function fillDecision(input: { now: number; gameStart: number; lockPrice: number; price: number | null }): FillDecision {
  if (input.now >= input.gameStart) return { action: "skip", reason: "missed" };
  if (input.now < input.gameStart - ORDER_LEAD_MINUTES * 60_000) return { action: "wait" };
  if (input.price === null || !Number.isFinite(input.price)) return { action: "wait" };
  // Tiny float error shouldn't decide a line, so compare in tenths of a cent.
  const drop = Math.round((input.lockPrice - input.price) * 1000) / 1000;
  if (drop > priceDropAllowance(input.lockPrice)) return { action: "skip", reason: "moved" };
  return { action: "buy", limit: Math.min(0.99, Math.round((input.price + MAX_SLIPPAGE) * 1000) / 1000) };
}
