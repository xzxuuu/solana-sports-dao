import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { RANDOM_SAMPLES, lowestBalance, sampleCommit, sampleTimes } from "../src/index";

const seed = "ab".repeat(32);
const start = Date.UTC(2026, 9, 8, 16);
const end = start + 24 * 3_600_000;

describe("balance check schedule", () => {
  it("is fixed by the seed: same seed, same times; different seed, different times", () => {
    assert.deepEqual(sampleTimes(seed, start, end), sampleTimes(seed, start, end));
    assert.notDeepEqual(sampleTimes(seed, start, end), sampleTimes("cd".repeat(32), start, end));
  });

  it("puts every check strictly inside the window, sorted", () => {
    const times = sampleTimes(seed, start, end);
    assert.equal(times.length, RANDOM_SAMPLES);
    for (const time of times) assert.ok(time > start && time < end);
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
  });

  it("spreads checks across the day rather than bunching them", () => {
    // Over many seeds, every quarter of the day sees checks.
    const quarters = [0, 0, 0, 0];
    for (let n = 0; n < 50; n += 1) {
      for (const time of sampleTimes(n.toString(16).padStart(64, "0"), start, end)) {
        quarters[Math.floor(((time - start) / (end - start)) * 4)] += 1;
      }
    }
    for (const count of quarters) assert.ok(count > 100, `quarters ${quarters}`);
  });

  it("commits with plain SHA-256 so anyone can check the reveal", () => {
    assert.equal(sampleCommit(seed), createHash("sha256").update(Buffer.from(seed, "hex")).digest("hex"));
  });

  it("returns nothing for an empty window", () => {
    assert.deepEqual(sampleTimes(seed, start, start), []);
  });
});

describe("lowestBalance", () => {
  it("keeps the dip", () => {
    assert.equal(lowestBalance(null, 500n), 500n);
    assert.equal(lowestBalance(500n, 0n), 0n);
    assert.equal(lowestBalance(100n, 900n), 100n);
  });
});
