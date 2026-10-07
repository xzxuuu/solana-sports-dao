import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ORDER_LEAD_MINUTES, fillDecision, priceDropAllowance } from "../src/fills";

const MINUTE = 60_000;
const start = 1_000 * MINUTE;
const at = (minutesBefore: number, lockPrice: number, price: number | null) =>
  fillDecision({ now: start - minutesBefore * MINUTE, gameStart: start, lockPrice, price });

describe("fills", () => {
  it("waits until shortly before the game", () => {
    assert.deepEqual(at(ORDER_LEAD_MINUTES + 1, 0.6, 0.6), { action: "wait" });
    assert.equal(at(ORDER_LEAD_MINUTES, 0.6, 0.6).action, "buy");
    assert.equal(at(1, 0.6, 0.6).action, "buy");
  });

  it("gives up on a line once its game has started", () => {
    assert.deepEqual(at(0, 0.6, 0.6), { action: "skip", reason: "missed" });
    assert.deepEqual(at(-30, 0.6, null), { action: "skip", reason: "missed" });
  });

  it("waits when the price can't be read", () => {
    assert.deepEqual(at(5, 0.6, null), { action: "wait" });
  });

  it("skips a favorite the market turned on after the lock", () => {
    // A star is ruled out: 70¢ to 58¢.
    assert.deepEqual(at(5, 0.7, 0.58), { action: "skip", reason: "moved" });
    // Normal drift is fine, and exactly 8¢ is still allowed.
    assert.equal(at(5, 0.7, 0.66).action, "buy");
    assert.equal(at(5, 0.7, 0.62).action, "buy");
  });

  it("holds longshots to a proportional limit", () => {
    assert.ok(Math.abs(priceDropAllowance(0.2) - 0.05) < 1e-9);
    assert.equal(at(5, 0.2, 0.16).action, "buy");
    assert.deepEqual(at(5, 0.2, 0.14), { action: "skip", reason: "moved" });
  });

  it("buys at the current price with a small slippage cap, even after a move in its favor", () => {
    assert.deepEqual(at(5, 0.55, 0.7), { action: "buy", limit: 0.72 });
    assert.deepEqual(at(5, 0.98, 0.985), { action: "buy", limit: 0.99 });
  });
});
