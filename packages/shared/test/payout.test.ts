import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitReturns } from "../src/payout";

describe("splitReturns", () => {
  it("pays holders 90% of winnings and returns the rest, and every refund, to the treasury", () => {
    const split = splitReturns([
      { status: "won", payoutUsdc: "250000000" }, // $100 at 40¢ came back $250
      { status: "lost", payoutUsdc: "0" },
      { status: "void", payoutUsdc: "30000000" }, // a push refunds its $30
      { status: "skipped", payoutUsdc: "20000000" }, // a line that sat out keeps its $20
    ]);
    assert.equal(split.holders, 225_000_000n);
    assert.equal(split.treasury, 25_000_000n + 30_000_000n + 20_000_000n);
  });

  it("never loses a base unit to rounding", () => {
    const split = splitReturns([{ status: "won", payoutUsdc: 1_000_001n }]);
    assert.equal(split.holders + split.treasury, 1_000_001n);
  });

  it("pays holders nothing on a day with no wins", () => {
    assert.deepEqual(splitReturns([{ status: "lost", payoutUsdc: "0" }, { status: "void", payoutUsdc: "5" }]), { holders: 0n, treasury: 5n });
  });
});
