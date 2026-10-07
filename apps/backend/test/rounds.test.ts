import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Proposal } from "@prisma/client";
import { config } from "../src/config";
import { nextClose, pickAdditions, splitStake } from "../src/jobs/tick";
import type { CandidateGame } from "../src/polymarket/gamma";
import { lamportsToUsdc } from "../src/prices";
import { distributionTree } from "../src/distribution";

const HOUR = 3_600_000;

describe("nextClose", () => {
  it("lands on the configured hour, at least an hour out", () => {
    for (const offset of [0, 0.5, 1, 1.5, 6, 23.9]) {
      const now = new Date(Date.UTC(2026, 9, 7, config.closeHourUtc) - offset * HOUR);
      const close = nextClose(now);
      assert.equal(close.getUTCHours(), config.closeHourUtc);
      assert.equal(close.getUTCMinutes(), 0);
      assert.ok(close.getTime() - now.getTime() > HOUR, `offset ${offset}`);
      assert.ok(close.getTime() - now.getTime() <= 25 * HOUR, `offset ${offset}`);
    }
  });
});

describe("splitStake", () => {
  it("splits in proportion and hands dust to the strongest line", () => {
    const shares = splitStake(1_000_000_001n, [34, 21, 16]);
    assert.equal(shares.reduce((sum, share) => sum + share, 0n), 1_000_000_001n);
    assert.ok(shares[0] > shares[1] && shares[1] > shares[2]);
  });

  it("matches the on-chain arithmetic for the Anchor test's book", () => {
    const stake = 1_500_000_000n;
    const expected = [3400n, 2100n, 1600n].map((votes) => (stake * votes) / 7100n);
    expected[0] += stake - expected.reduce((sum, share) => sum + share, 0n);
    assert.deepEqual(splitStake(stake, [34, 21, 16]), expected);
  });

  it("returns zeros when there is nothing to weigh", () => {
    assert.deepEqual(splitStake(100n, [0, 0]), [0n, 0n]);
  });
});

describe("pickAdditions", () => {
  let next = 0;
  const game = (sport: CandidateGame["sport"], volume: number): CandidateGame => {
    next += 1;
    const side = { conditionId: String(next), outcomeIndex: 0, tokenId: "t", negRisk: false, team: "A", teamAbbr: "A", teamLogo: null, teamColor: null, teamRecord: null, price: 0.5 };
    return { eventSlug: `${sport}-${next}`, sport, league: sport, leagueName: sport, title: "A vs B", gameStart: new Date(), volume, liquidity: 1_000_000, spread: 0.01, sides: [side, { ...side, outcomeIndex: 1 }] };
  };
  const existing = (games: CandidateGame[]) =>
    games.flatMap((entry) => [0, 1].map(() => ({ eventSlug: entry.eventSlug, sport: entry.sport }) as Proposal));

  it("takes the busiest games per sport first, then fills by volume up to 8", () => {
    const pool = [
      ...Array.from({ length: 6 }, (_, index) => game("nfl", 1000 - index)),
      game("nba", 5),
      game("nba", 4),
      game("nba", 3),
      game("soccer", 2),
    ];
    const picked = pickAdditions([], pool);
    assert.equal(picked.length, 8);
    const count = (sport: string) => picked.filter((entry) => entry.sport === sport).length;
    assert.ok(count("nba") >= config.gamesPerSport);
    assert.equal(count("soccer"), 1);
    assert.ok(count("nfl") <= 4);
  });

  it("leaves out games too thin or too wide to take the bet, however busy", () => {
    const thin = { ...game("nfl", 9_999), liquidity: config.minLiquidityUsd - 1 };
    const wide = { ...game("nfl", 9_998), spread: config.maxSpread + 0.01 };
    const fine = game("nfl", 1);
    assert.deepEqual(pickAdditions([], [thin, wide, fine]).map((entry) => entry.eventSlug), [fine.eventSlug]);
  });

  it("never re-adds a game already on the slate and respects the cap", () => {
    const first = game("mlb", 10);
    const pool = [first, game("mlb", 9)];
    assert.deepEqual(pickAdditions(existing([first]), pool).map((entry) => entry.eventSlug), [pool[1].eventSlug]);
    const full = Array.from({ length: 8 }, () => game("mlb", 1));
    assert.deepEqual(pickAdditions(existing(full), [game("nfl", 100)]), []);
  });
});

describe("money", () => {
  it("values lamports in USDC base units", () => {
    assert.equal(lamportsToUsdc(1_820_000_000n, 116.68), 212_357_600n);
    assert.equal(lamportsToUsdc(0n, 150), 0n);
  });
});

describe("distributionTree", () => {
  const holders = [
    { wallet: "11111111111111111111111111111112", amount: "30" },
    { wallet: "SysvarRent111111111111111111111111111111111", amount: "70" },
    { wallet: "not-a-key", amount: "1000" },
  ];

  it("ignores junk wallets and splits by balance", () => {
    const tree = distributionTree(holders, 1_000n);
    assert.ok(tree);
    assert.equal(tree.entries.length, 2);
    assert.equal(tree.entries.reduce((sum, entry) => sum + entry.share, 0n), 1_000n);
  });

  it("is the same tree no matter how the snapshot is ordered", () => {
    const a = distributionTree(holders, 1_000n);
    const b = distributionTree([...holders].reverse(), 1_000n);
    assert.deepEqual(Buffer.from(a!.root), Buffer.from(b!.root));
  });

  it("returns null for an empty payout", () => {
    assert.equal(distributionTree(holders, 0n), null);
  });

  it("pays 90% by balance and the 10% sharp pot to pickers by balance times score", () => {
    const [small, big] = ["11111111111111111111111111111112", "SysvarRent111111111111111111111111111111111"];
    const tree = distributionTree(
      [
        { wallet: small, amount: "30" },
        { wallet: big, amount: "70" },
      ],
      10_000n,
      // Only the small holder picked, and their card scored.
      [{ wallet: small, weight: 30n * 5n }],
    );
    const share = (wallet: string) => tree!.entries.find((entry) => entry.wallet === wallet)!.share;
    // Holders split 9 000 by 30/70; the picker takes all 1 000 of the sharp pot.
    assert.equal(share(big), 6_300n);
    assert.equal(share(small), 2_700n + 1_000n);
    assert.equal(tree!.entries.reduce((sum, entry) => sum + entry.share, 0n), 10_000n);
  });

  it("gives holders everything when no card scored", () => {
    const withLosers = distributionTree(holders, 1_000n, [{ wallet: holders[0].wallet, weight: 0n }]);
    const plain = distributionTree(holders, 1_000n);
    assert.deepEqual(Buffer.from(withLosers!.root), Buffer.from(plain!.root));
  });

  it("never pays the sharp pot to a junk address", () => {
    const tree = distributionTree(holders, 1_000n, [{ wallet: "not-a-key", weight: 99n }]);
    assert.equal(tree!.entries.reduce((sum, entry) => sum + entry.share, 0n), 1_000n);
    assert.ok(tree!.entries.every((entry) => entry.wallet !== "not-a-key"));
  });
});
