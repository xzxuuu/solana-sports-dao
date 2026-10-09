import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientAddress, practiceKey, unverifiedKey, windowLimit } from "../src/limits";

/** Just enough of a Hono context for the limiter helpers. */
function ctx(headers: Record<string, string>, body?: unknown) {
  return {
    req: {
      header: (name: string) => headers[name.toLowerCase()],
      json: async () => body,
    },
  } as unknown as Parameters<typeof clientAddress>[0];
}

describe("client address for rate limits", () => {
  it("trusts the last X-Forwarded-For entry, which the edge appends, not the first a client sent", () => {
    assert.equal(clientAddress(ctx({ "x-forwarded-for": "9.9.9.9, 203.0.113.7" })), "203.0.113.7");
    assert.equal(clientAddress(ctx({ "x-forwarded-for": "203.0.113.7" })), "203.0.113.7");
  });

  it("falls back to a shared bucket when no header is present", () => {
    assert.equal(clientAddress(ctx({})), "local");
  });
});

describe("write rate-limit keys", () => {
  const WALLET = "68vHwqmN3kXcV915CEakAW6ejVqDPJePc7g5gK5d3C18";
  const PRACTICE = "test:5ba11ed0-0000-4000-8000-00000000000f";

  it("doesn't charge a wallet's writes before its signature is checked", async () => {
    assert.equal(await unverifiedKey(ctx({ "x-forwarded-for": "203.0.113.7" }, { voter: WALLET })), null);
  });

  it("charges unsigned practice ids and junk to the shared address", async () => {
    assert.equal(await unverifiedKey(ctx({ "x-forwarded-for": "203.0.113.7" }, { voter: PRACTICE })), "addr:203.0.113.7");
    assert.equal(await unverifiedKey(ctx({ "x-forwarded-for": "203.0.113.7" }, { voter: "nope" })), "addr:203.0.113.7");
  });

  it("keys a practice id on the id itself, and never a wallet", async () => {
    assert.equal(await practiceKey(ctx({}, { voter: PRACTICE })), `voter:${PRACTICE}`);
    assert.equal(await practiceKey(ctx({}, { voter: WALLET })), null);
  });
});

describe("windowLimit", () => {
  it("passes up to the max in a window, then says how long to wait", () => {
    const hit = windowLimit({ windowMs: 60_000, max: 2 });
    assert.equal(hit("a"), null);
    assert.equal(hit("a"), null);
    assert.ok((hit("a") ?? 0) > 0);
    assert.equal(hit("b"), null, "keys are counted separately");
  });
});
