import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Proposal } from "@prisma/client";
import { config } from "../src/config";
import { additionRoom, nextClose, pickAdditions, proposalUpdate, splitStake } from "../src/jobs/tick";
import type { CandidateGame } from "../src/polymarket/gamma";
import { lamportsToUsdc } from "../src/prices";
import { distributionTree } from "../src/distribution";

const HOUR = 3_600_000;
const MINUTE = 60_000;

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

describe("additionRoom", () => {
  const lock = Date.UTC(2026, 9, 8, 16);
  const start = lock - 24 * HOUR;
  const at = (minutes: number) => start + minutes * 60_000;
  const slot = (slug: string) => ({ eventSlug: slug, sport: "nba", gameStart: new Date(lock + 3 * HOUR), addedAt: new Date(start) }) as unknown as Proposal;
  const board = (count: number) => Array.from({ length: count }, (_, index) => slot(`game-${index}`));

  it("opens with eight games", () => {
    assert.equal(additionRoom([], start, lock, at(1), Infinity), 8);
    assert.equal(additionRoom([], start, lock, at(1), 4), 4, "a live round can't open past its cap");
  });

  it("doesn't grow in minutes: the board holds eight until the first hour is up", () => {
    assert.equal(additionRoom(board(8), start, lock, at(1), Infinity), 0);
    assert.equal(additionRoom(board(8), start, lock, at(59), Infinity), 1, "half an hour in, one more");
    assert.equal(additionRoom(board(8), start, lock, at(60), Infinity), 2, "an hour in, two more");
  });

  it("adds two an hour since the open, up to the board's ceiling", () => {
    assert.equal(additionRoom(board(10), start, lock, at(60), Infinity), 0, "the hour's two have joined");
    assert.equal(additionRoom(board(12), start, lock, at(120), Infinity), 0);
    assert.equal(additionRoom(board(12), start, lock, at(180), Infinity), 2, "the next hour's two");
    assert.equal(additionRoom(board(16), start, lock, at(600), Infinity), 0, "the board is at its ceiling");
  });

  it("counts every game on the round, including one that can no longer be bet", () => {
    const stuck = { ...slot("stuck"), gameStart: new Date(lock + 5 * 60_000) } as Proposal;
    assert.equal(additionRoom([...board(7), stuck], start, lock, at(60), Infinity), 2, "the stuck game still takes a place on the chain");
  });

  it("stops adding in the last hour before the lock, and for a live round at its eight", () => {
    // Two hours before the lock the board can hold its ceiling of 16, so eight more may join.
    assert.equal(additionRoom(board(8), start, lock, lock - 2 * HOUR, Infinity), 8);
    assert.equal(additionRoom(board(8), start, lock, lock - HOUR, Infinity), 0);
    assert.equal(additionRoom(board(8), start, lock, at(600), 8), 0);
  });
});

describe("pickAdditions", () => {
  const LOCK = Date.UTC(2026, 9, 9, 16);
  let next = 0;
  const game = (sport: CandidateGame["sport"], volume: number): CandidateGame => {
    next += 1;
    const side = { conditionId: String(next), outcomeIndex: 0, tokenId: "t", negRisk: false, team: "A", teamAbbr: "A", teamLogo: null, teamColor: null, teamRecord: null, price: 0.5 };
    return { eventSlug: `${sport}-${next}`, sport, league: sport, leagueName: sport, title: "A vs B", gameStart: new Date(LOCK + 3 * HOUR), volume, liquidity: 1_000_000, spread: 0.01, sides: [side, { ...side, outcomeIndex: 1 }] };
  };
  const existing = (games: CandidateGame[]) =>
    games.flatMap((entry) => [0, 1].map(() => ({ eventSlug: entry.eventSlug, sport: entry.sport, gameStart: entry.gameStart }) as Proposal));

  it("takes the busiest games across every sport, up to 8, with no sport over 4", () => {
    const pool = [
      ...Array.from({ length: 6 }, (_, index) => game("esports", 900_000 - index)),
      game("nhl", 250_000),
      game("nba", 70_000),
      game("soccer", 30_000),
      game("college", 20_000),
      game("nfl", 10_000),
      game("other", 6_000),
    ];
    const picked = pickAdditions([], pool, LOCK, 8);
    assert.equal(picked.length, 8);
    const count = (sport: string) => picked.filter((entry) => entry.sport === sport).length;
    assert.equal(count("esports"), 4, "the busiest sport is capped");
    assert.deepEqual(
      picked.slice(4).map((entry) => entry.sport),
      ["nhl", "nba", "soccer", "college"],
      "then the next busiest games, whatever the sport",
    );
  });

  it("opens with eight games, then lets every game that qualifies later join", () => {
    const pool = Array.from({ length: 10 }, (_, index) => game(index % 2 ? "nba" : "nhl", 100_000 - index));
    const opening = pickAdditions([], pool, LOCK, 8);
    assert.equal(opening.length, 8, "a day opens with eight");
    // The two busiest games left out of the eight qualify too, and so do a surge and two more later on.
    const leftOut = pool.slice(8);
    const surge = game("soccer", 900_000);
    const later = [game("nfl", 50_000), game("nfl", 40_000)];
    const late = pickAdditions(existing(opening), [...pool, surge, ...later], LOCK);
    assert.deepEqual(new Set(late.map((entry) => entry.eventSlug)), new Set([...leftOut, surge, ...later].map((entry) => entry.eventSlug)));
  });

  it("applies the sport cap only to the opening eight", () => {
    const opening = pickAdditions([], Array.from({ length: 6 }, (_, index) => game("mlb", 100_000 - index)), LOCK, 8);
    assert.equal(opening.length, 4, "no more than four from one sport at the open");
    // Later, three more mlb games qualify and all join, though four are already on the board: no sport cap once the day is open.
    const later = pickAdditions(existing(opening), Array.from({ length: 3 }, (_, index) => game("mlb", 10_000 - index)), LOCK);
    assert.equal(later.length, 3);
  });

  it("leaves out games under the volume floor", () => {
    const quiet = game("nba", config.minVolumeUsd - 1);
    const busy = game("nba", config.minVolumeUsd);
    assert.deepEqual(pickAdditions([], [quiet, busy], LOCK).map((entry) => entry.eventSlug), [busy.eventSlug]);
  });

  it("leaves out games too thin or too wide to take the bet, however busy", () => {
    const thin = { ...game("nfl", 99_999), liquidity: config.minLiquidityUsd - 1 };
    const wide = { ...game("nfl", 99_998), spread: config.maxSpread + 0.01 };
    const fine = game("nfl", 10_000);
    assert.deepEqual(pickAdditions([], [thin, wide, fine], LOCK).map((entry) => entry.eventSlug), [fine.eventSlug]);
  });

  it("never re-adds a game already on the slate and respects the cap", () => {
    const first = game("mlb", 10_000);
    const pool = [first, game("mlb", 9_000)];
    assert.deepEqual(pickAdditions(existing([first]), pool, LOCK).map((entry) => entry.eventSlug), [pool[1].eventSlug]);
    const full = Array.from({ length: 8 }, () => game("mlb", 10_000));
    // A live round is bound by the on-chain program's eight games.
    assert.deepEqual(pickAdditions(existing(full), [game("nfl", 100_000)], LOCK, 0), []);
  });

  it("never adds a game that starts at the lock or within the margin after it", () => {
    const atLock = { ...game("esports", 900_000), gameStart: new Date(LOCK) };
    const justAfter = { ...game("esports", 800_000), gameStart: new Date(LOCK + 10 * MINUTE) };
    const fine = { ...game("esports", 700_000), gameStart: new Date(LOCK + 20 * MINUTE) };
    assert.deepEqual(pickAdditions([], [atLock, justAfter, fine], LOCK).map((entry) => entry.eventSlug), [fine.eventSlug]);
  });

  it("frees the slot of a game that can no longer be bet, so a playable one takes it", () => {
    const stuck = { ...game("esports", 900_000), gameStart: new Date(LOCK) };
    const onBoard = Array.from({ length: 7 }, () => game("mlb", 10_000));
    const next = game("nfl", 5_000);
    const picked = pickAdditions(existing([stuck, ...onBoard]), [stuck, next], LOCK);
    assert.deepEqual(picked.map((entry) => entry.eventSlug), [next.eventSlug]);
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

  it("pays every holder, pickers included, purely by balance", () => {
    const [small, big] = ["11111111111111111111111111111112", "SysvarRent111111111111111111111111111111111"];
    const tree = distributionTree(
      [
        { wallet: small, amount: "30" },
        { wallet: big, amount: "70" },
      ],
      9_000n,
    );
    const share = (wallet: string) => tree!.entries.find((entry) => entry.wallet === wallet)!.share;
    assert.equal(share(small), 2_700n);
    assert.equal(share(big), 6_300n);
  });
});

describe("proposalUpdate", () => {
  const side = (conditionId: string, outcomeIndex: number, price: number) => ({ conditionId, outcomeIndex, tokenId: "t", negRisk: false, team: "A", teamAbbr: "A", teamLogo: null, teamColor: null, teamRecord: null, price });
  const kickoff = Date.UTC(2026, 9, 9, 20);
  const game = (start: number, price: number, volume: number): CandidateGame => ({ eventSlug: "nba-1", sport: "nba", league: "nba", leagueName: "NBA", title: "A vs B", gameStart: new Date(start), volume, liquidity: 1, spread: 0.01, sides: [side("c1", 0, price), side("c1", 1, 1 - price)] });
  const proposal = { conditionId: "c1", outcomeIndex: 0, eventSlug: "nba-1", price: 0.5, volume: 1_000, gameStart: new Date(kickoff) };

  it("reports nothing when the market hasn't moved", () => {
    assert.equal(proposalUpdate(proposal, [game(kickoff, 0.5, 1_000)]), null);
  });

  it("follows a moved price, volume, and kickoff, so a postponed game is timed from its new start", () => {
    const moved = proposalUpdate(proposal, [game(kickoff + 3 * HOUR, 0.6, 2_000)]);
    assert.deepEqual(moved, { price: 0.6, volume: 2_000, gameStart: new Date(kickoff + 3 * HOUR) });
  });
});
