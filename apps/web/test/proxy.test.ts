import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { backendTarget } from "../lib/proxy";

const BASE = "https://backend.example";

describe("backendTarget", () => {
  it("forwards the API's own routes, query and all", () => {
    assert.equal(backendTarget(BASE, ["rounds", "current"], "?x=1")?.toString(), "https://backend.example/rounds/current?x=1");
    assert.equal(backendTarget(BASE, ["health"], "")?.toString(), "https://backend.example/health");
    assert.equal(backendTarget(`${BASE}/`, ["me"], "")?.toString(), "https://backend.example/me");
  });

  it("never lets an encoded slash turn the path into another host", () => {
    assert.equal(backendTarget(BASE, ["/attacker.example/collect"], ""), null);
    assert.equal(backendTarget(BASE, ["\\attacker.example", "collect"], ""), null);
    assert.equal(backendTarget(BASE, ["rounds", "..", "..", "secret"], ""), null);
    assert.equal(backendTarget(BASE, ["rounds", ".", "current"], ""), null);
    assert.equal(backendTarget(BASE, ["rounds", "", "current"], ""), null);
  });

  it("forwards nothing outside the API's routes", () => {
    assert.equal(backendTarget(BASE, ["admin"], ""), null);
    assert.equal(backendTarget(BASE, [], ""), null);
  });
});
