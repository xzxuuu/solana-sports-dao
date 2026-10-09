import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMerkle, categorizeSport, categoryFor, cleanNickname, hashLeaf, nicknameFor, pickScore, proRataShares, verifyMerkle } from "../src/index";

describe("nicknames", () => {
  it("are stable per id and look like a handle", () => {
    const id = "test:e0065f78-c740-4691-a786-55c7fabe2782";
    assert.equal(nicknameFor(id), nicknameFor(id));
    assert.match(nicknameFor(id), /^[A-Z][a-z]+ [A-Z][a-z]+ \d{1,2}$/);
    assert.notEqual(nicknameFor(id), nicknameFor(`${id}x`));
  });

  it("accepts tidy names and rejects junk", () => {
    assert.equal(cleanNickname("  Night   Owl "), "Night Owl");
    assert.equal(cleanNickname("Zoë_9"), "Zoë_9");
    assert.equal(cleanNickname("Zoë!9"), null);
    assert.equal(cleanNickname("Zoë-9"), "Zoë-9");
    assert.equal(cleanNickname("x"), null);
    assert.equal(cleanNickname("a".repeat(25)), null);
    assert.equal(cleanNickname("<script>"), null);
  });
});

describe("merkle", () => {
  const wallet = (seed: number) => Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index) % 256);

  it("proves every leaf, including the promoted odd one", () => {
    for (const size of [1, 2, 3, 5, 8]) {
      const leaves = Array.from({ length: size }, (_, index) => hashLeaf(wallet(index), BigInt(index + 1)));
      const tree = buildMerkle(leaves);
      leaves.forEach((leaf, index) => assert.ok(verifyMerkle(tree.root, leaf, tree.proofs[index]), `size ${size} leaf ${index}`));
    }
  });

  it("rejects a leaf with the wrong amount", () => {
    const leaves = [hashLeaf(wallet(1), 10n), hashLeaf(wallet(2), 20n)];
    const tree = buildMerkle(leaves);
    assert.equal(verifyMerkle(tree.root, hashLeaf(wallet(1), 11n), tree.proofs[0]), false);
  });

  it("splits a payout pro rata without losing a unit", () => {
    const shares = proRataShares(
      [
        { wallet: wallet(1), amount: 1n },
        { wallet: wallet(2), amount: 1n },
        { wallet: wallet(3), amount: 1n },
      ],
      100n,
    );
    assert.deepEqual(shares.map((share) => share.share), [33n, 33n, 34n]);
    assert.deepEqual(proRataShares([], 100n), []);
  });
});

describe("pickScore", () => {
  it("scores a win at the odds, and a loss as the points lost", () => {
    assert.equal(pickScore(100, 0.5, "won"), 100);
    assert.equal(pickScore(40, 0.5, "lost"), -40);
    assert.equal(pickScore(40, 0.5, "void"), 0);
  });

  it("never scores a pick above the band the slate takes, however small the stored price", () => {
    // A near-zero stored price can't make a pick worth thousands: it's scored at the 2-cent floor (49x).
    assert.equal(pickScore(100, 0.015, "won"), pickScore(100, 0.02, "won"));
    assert.equal(pickScore(100, 0, "won"), pickScore(100, 0.02, "won"));
    assert.ok(Number.isFinite(pickScore(100, 0, "won")));
  });
});

describe("categorizeSport", () => {
  it("puts each league in one of the board's categories, and anything unknown in other", () => {
    assert.equal(categorizeSport("nfl"), "nfl");
    assert.equal(categorizeSport("cfl"), "nfl");
    assert.equal(categorizeSport("wnba"), "nba");
    assert.equal(categorizeSport("bkcl"), "nba", "basketball abroad is basketball");
    assert.equal(categorizeSport("khl"), "nhl", "hockey abroad is hockey");
    assert.equal(categorizeSport("npb"), "mlb", "baseball abroad is baseball");
    assert.equal(categorizeSport("epl"), "soccer");
    assert.equal(categorizeSport("cfb"), "college");
    assert.equal(categorizeSport("cs2"), "esports");
    assert.equal(categorizeSport("wta"), "tennis");
    assert.equal(categorizeSport("ufc"), "fights");
    assert.equal(categorizeSport("ipl"), "cricket");
    assert.equal(categorizeSport("pga"), "other", "golf isn't a head-to-head board yet");
    assert.equal(categorizeSport("not-a-league"), "other");
    assert.equal(categorizeSport(" NBA "), "nba", "case and spacing don't matter");
  });
});

describe("categoryFor", () => {
  it("categorizes a league Polymarket adds after the snapshot, from its tags", () => {
    assert.equal(categoryFor("bkxyz", ["28"]), "nba");
    assert.equal(categoryFor("newtour", ["864"]), "tennis");
    assert.equal(categoryFor("newfight", ["683"]), "fights");
    assert.equal(categoryFor("newcup", ["517", "99999"]), "cricket");
  });

  it("names the leagues whose tags don't say what they are", () => {
    assert.equal(categoryFor("acn", ["1", "102974"]), "soccer", "Africa Cup of Nations");
    assert.equal(categoryFor("wbc", ["1", "10063"]), "mlb", "World Baseball Classic");
  });
});
