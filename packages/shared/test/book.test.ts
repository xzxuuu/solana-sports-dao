import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CONVICTION_FLOOR, buildBook, groupGames, pickScore, type ProposalView } from "../src/index";

const line = (index: number, game: number, crowd: number) => ({ index, game, crowd });

describe("buildBook", () => {
  it("resizes the README example: 40/30/20/10 keeps three lines at 44/33/22", () => {
    const book = buildBook([line(0, 0, 40), line(2, 1, 30), line(4, 2, 20), line(6, 3, 10)]);
    assert.deepEqual(book.map((entry) => entry.index), [0, 2, 4]);
    assert.deepEqual(book.map((entry) => Math.round(entry.stakeShare * 100)), [44, 33, 22]);
  });

  it("shares always add up to the whole stake", () => {
    const book = buildBook([line(0, 0, 33.33), line(2, 1, 33.33), line(4, 2, 33.34)]);
    assert.ok(Math.abs(book.reduce((sum, entry) => sum + entry.stakeShare, 0) - 1) < 1e-12);
  });

  it("keeps only the side the crowd leans to within a game", () => {
    const book = buildBook([line(0, 0, 25), line(1, 0, 35), line(2, 1, 40)]);
    assert.deepEqual(book.map((entry) => entry.index), [2, 1]);
  });

  it("skips a game the crowd splits exactly evenly", () => {
    const book = buildBook([line(0, 0, 50), line(1, 0, 50)]);
    assert.deepEqual(book, []);
  });

  it("drops sides under the floor, but keeps a side exactly at it", () => {
    const book = buildBook([line(0, 0, CONVICTION_FLOOR), line(2, 1, CONVICTION_FLOOR - 0.01), line(4, 2, 50)]);
    assert.deepEqual(book.map((entry) => entry.index), [4, 0]);
  });

  it("keeps the top three, breaking ties toward the lower index", () => {
    const book = buildBook([line(6, 3, 20), line(0, 0, 20), line(4, 2, 20), line(2, 1, 20), line(8, 4, 20)]);
    assert.deepEqual(book.map((entry) => entry.index), [0, 2, 4]);
  });

  it("returns nothing when nobody has picked", () => {
    assert.deepEqual(buildBook([line(0, 0, 0), line(1, 0, 0)]), []);
    assert.deepEqual(buildBook([]), []);
  });

  it("treats non-finite crowd values as zero", () => {
    assert.deepEqual(buildBook([line(0, 0, Number.NaN), line(1, 0, 30)]).map((entry) => entry.index), [1]);
  });
});

describe("pickScore", () => {
  it("pays the fair-odds profit on a win", () => {
    assert.equal(pickScore(40, 0.5, "won"), 40);
    assert.ok(Math.abs(pickScore(30, 0.25, "won") - 90) < 1e-9);
  });

  it("loses the points on a loss and nothing on a push or an open game", () => {
    assert.equal(pickScore(40, 0.5, "lost"), -40);
    assert.equal(pickScore(40, 0.5, "void"), 0);
    assert.equal(pickScore(40, 0.5, null), 0);
  });
});

describe("groupGames", () => {
  const side = (index: number, game: number, gameStart: string): ProposalView => ({
    index,
    game,
    sport: "nfl",
    league: "nfl",
    leagueName: "NFL",
    conditionId: "c".repeat(64),
    outcomeIndex: index % 2,
    team: `T${index}`,
    teamAbbr: `T${index}`,
    teamLogo: null,
    teamColor: null,
    teamRecord: null,
    opponent: "",
    title: `Game ${game}`,
    gameStart,
    price: 0.5,
    crowd: 0,
    result: null,
    polymarketUrl: "",
  });

  it("pairs sides by game and orders games by start time", () => {
    const games = groupGames([
      side(3, 1, "2026-10-09T00:00:00Z"),
      side(0, 0, "2026-10-10T00:00:00Z"),
      side(2, 1, "2026-10-09T00:00:00Z"),
      side(1, 0, "2026-10-10T00:00:00Z"),
    ]);
    assert.deepEqual(games.map((game) => game.game), [1, 0]);
    assert.deepEqual(games[0].sides.map((entry) => entry.index), [2, 3]);
  });

  it("leaves out a game that is missing a side", () => {
    assert.equal(groupGames([side(0, 0, "2026-10-10T00:00:00Z")]).length, 0);
  });
});
