import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientAddress, voterKey } from "../src/limits";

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

describe("voter rate-limit key", () => {
  it("pairs the voter with the client address, so another client can't spend this voter's allowance", async () => {
    const mine = await voterKey(ctx({ "x-forwarded-for": "203.0.113.7" }, { voter: "wallet1" }));
    const theirs = await voterKey(ctx({ "x-forwarded-for": "198.51.100.2" }, { voter: "wallet1" }));
    assert.notEqual(mine, theirs);
    assert.match(mine, /wallet1@203\.0\.113\.7$/);
  });
});
