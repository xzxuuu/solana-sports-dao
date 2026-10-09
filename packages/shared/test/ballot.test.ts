import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ballotMessage, cardsDigest, nameMessage, readMessage } from "../src/index";

describe("ballotMessage", () => {
  it("is the same card no matter how the picks are ordered, and drops zeros", () => {
    const signedAt = "2026-10-08T12:00:00.000Z";
    const a = ballotMessage({ roundId: 7, allocations: { "6": 30, "0": 40, "3": 30, "5": 0 }, signedAt, site: "lockroom.example" });
    const b = ballotMessage({ roundId: 7, allocations: { "3": 30, "6": 30, "0": 40 }, signedAt, site: "lockroom.example" });
    assert.equal(a, b);
    assert.equal(a, "Lockroom card\nSite: lockroom.example\nRound: 7\nPicks: 0=40,3=30,6=30\nSigned: 2026-10-08T12:00:00.000Z");
  });

  it("changes with the round, the picks, and the time", () => {
    const base = { roundId: 7, allocations: { "0": 100 }, signedAt: "2026-10-08T12:00:00.000Z", site: "lockroom.example" };
    const message = ballotMessage(base);
    assert.notEqual(message, ballotMessage({ ...base, roundId: 8 }));
    assert.notEqual(message, ballotMessage({ ...base, allocations: { "1": 100 } }));
    assert.notEqual(message, ballotMessage({ ...base, signedAt: "2026-10-08T12:00:01.000Z" }));
    assert.notEqual(nameMessage({ name: "x", signedAt: base.signedAt, site: base.site }), message);
  });

  it("names its site, so a card signed on another site never matches ours", () => {
    const signedAt = "2026-10-08T12:00:00.000Z";
    assert.notEqual(
      ballotMessage({ roundId: 7, allocations: { "0": 100 }, signedAt, site: "lockroom.example" }),
      ballotMessage({ roundId: 7, allocations: { "0": 100 }, signedAt, site: "evil.example" }),
    );
    assert.notEqual(
      nameMessage({ name: "Fox", signedAt, site: "lockroom.example" }),
      nameMessage({ name: "Fox", signedAt, site: "evil.example" }),
    );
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

describe("readMessage", () => {
  it("names the site it was signed on, so the wallet shows which site is asking", () => {
    const message = readMessage({ voter: "W1", signedAt: "2026-10-09T13:00:00.000Z", site: "lockroom.example" });
    assert.equal(message, "Lockroom picks\nSite: lockroom.example\nWallet: W1\nSigned: 2026-10-09T13:00:00.000Z");
    assert.notEqual(message, readMessage({ voter: "W1", signedAt: "2026-10-09T13:00:00.000Z", site: "evil.example" }));
  });
});
