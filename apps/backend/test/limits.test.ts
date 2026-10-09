import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { config } from "../src/config";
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

describe("the web proxy's visitor address", () => {
  it("is trusted only when the proxy presents the shared secret", () => {
    const saved = config.proxySecret;
    config.proxySecret = "secret-for-tests";
    try {
      const visitor = { "x-lockroom-visitor": "203.0.113.50" };
      assert.equal(clientAddress(ctx({ "x-lockroom-proxy": "secret-for-tests", ...visitor })), "203.0.113.50");
      assert.equal(clientAddress(ctx({ "x-lockroom-proxy": "guess", "x-forwarded-for": "198.51.100.2", ...visitor })), "198.51.100.2", "a wrong secret is ignored");
      assert.equal(clientAddress(ctx({ "x-forwarded-for": "198.51.100.2", ...visitor })), "198.51.100.2", "no secret, no trust");
    } finally {
      config.proxySecret = saved;
    }
  });
});

describe("write rate-limit keys", () => {
  const WALLET = "68vHwqmN3kXcV915CEakAW6ejVqDPJePc7g5gK5d3C18";
  const PRACTICE = "test:5ba11ed0-0000-4000-8000-00000000000f";

  it("counts a wallet's unsigned writes against the visitor who sent them, before any lookup", async () => {
    assert.equal(await unverifiedKey(ctx({ "x-forwarded-for": "203.0.113.7" }, { voter: WALLET })), "addr:203.0.113.7");
  });

  it("charges unsigned practice ids and junk to the visitor's address", async () => {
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
