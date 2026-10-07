import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ballotMessage, cardsDigest, nameMessage, sharpScore } from "../src/index";

describe("ballotMessage", () => {
  it("is the same card no matter how the picks are ordered, and drops zeros", () => {
    const signedAt = "2026-10-08T12:00:00.000Z";
    const a = ballotMessage({ roundId: 7, allocations: { "6": 30, "0": 40, "3": 30, "5": 0 }, signedAt });
    const b = ballotMessage({ roundId: 7, allocations: { "3": 30, "6": 30, "0": 40 }, signedAt });
    assert.equal(a, b);
    assert.equal(a, "Lockroom card\nRound: 7\nPicks: 0=40,3=30,6=30\nSigned: 2026-10-08T12:00:00.000Z");
  });

  it("changes with the round, the picks, and the time", () => {
    const base = { roundId: 7, allocations: { "0": 100 }, signedAt: "2026-10-08T12:00:00.000Z" };
    const message = ballotMessage(base);
    assert.notEqual(message, ballotMessage({ ...base, roundId: 8 }));
    assert.notEqual(message, ballotMessage({ ...base, allocations: { "1": 100 } }));
    assert.notEqual(message, ballotMessage({ ...base, signedAt: "2026-10-08T12:00:01.000Z" }));
    assert.notEqual(nameMessage({ name: "x", signedAt: base.signedAt }), message);
  });
});

describe("cardsDigest", () => {
  const cards = [
    { voter: "B", message: "m2", signature: "s2" },
    { voter: "A", message: "m1", signature: "s1" },
  ];

  it("ignores order and commits to every field", () => {
    assert.deepEqual(cardsDigest(cards), cardsDigest([...cards].reverse()));
    assert.notDeepEqual(cardsDigest(cards), cardsDigest([cards[0], { ...cards[1], signature: "s1x" }]));
    assert.equal(cardsDigest([]).length, 32);
  });
});

describe("sharpScore", () => {
  it("counts winners at the closing odds and nothing else", () => {
    const score = sharpScore([
      { percent: 40, price: 0.5, result: "won" },
      { percent: 30, price: 0.25, result: "won" },
      { percent: 20, price: 0.6, result: "lost" },
      { percent: 10, price: 0.5, result: "void" },
    ]);
    // 40 / 0.5 + 30 / 0.25 = 80 + 120 = 200, scaled by 1e6.
    assert.equal(score, 200_000_000n);
    assert.equal(sharpScore([{ percent: 100, price: 0.5, result: null }]), 0n);
  });

  it("is linear, so splitting a card across wallets earns nothing extra", () => {
    const whole = sharpScore([{ percent: 100, price: 0.4, result: "won" }]);
    const half = sharpScore([{ percent: 50, price: 0.4, result: "won" }]);
    assert.equal(half * 2n, whole);
  });
});
