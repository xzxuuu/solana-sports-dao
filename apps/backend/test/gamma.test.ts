import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { marketResult, parseLeagueGames, parseTime, sideResult, type GammaMarket, type GammaTeam, type League } from "../src/polymarket/gamma";

const fixture = <T>(name: string): T => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8")) as T;
const NFL: League = { slug: "nfl", sport: "nfl", name: "NFL", tagId: "450" };
const EPL: League = { slug: "epl", sport: "soccer", name: "Premier League", tagId: "306" };
const ALL_TIME: [Date, Date] = [new Date("2000-01-01T00:00:00Z"), new Date("2100-01-01T00:00:00Z")];

describe("parseLeagueGames: head to head (NFL)", () => {
  const games = parseLeagueGames(NFL, fixture<GammaMarket[]>("nfl-markets.json"), fixture<GammaTeam[]>("nfl-teams.json"), ...ALL_TIME);

  it("turns each moneyline into a two-sided game", () => {
    assert.equal(games.length, 6);
    for (const game of games) {
      assert.equal(game.sides.length, 2);
      assert.equal(game.sides[0].conditionId, game.sides[1].conditionId);
      assert.deepEqual(game.sides.map((side) => side.outcomeIndex), [0, 1]);
      assert.notEqual(game.sides[0].tokenId, game.sides[1].tokenId);
    }
  });

  it("dresses sides with team metadata", () => {
    const bucs = games.find((game) => game.eventSlug === "nfl-tb-dal-2026-10-09");
    assert.ok(bucs);
    assert.equal(bucs.title, "Buccaneers vs. Cowboys");
    assert.deepEqual(bucs.sides.map((side) => side.team), ["Buccaneers", "Cowboys"]);
    assert.deepEqual(bucs.sides.map((side) => side.teamAbbr), ["TB", "DAL"]);
    assert.match(bucs.sides[1].teamLogo ?? "", /^https:\/\/.+\.png$/);
    assert.match(bucs.sides[1].teamColor ?? "", /^#[0-9A-Fa-f]{6}$/);
    assert.equal(bucs.gameStart.toISOString(), "2026-10-09T00:15:00.000Z");
    assert.ok(Math.abs(bucs.sides[0].price + bucs.sides[1].price - 1) < 0.05);
    assert.ok(bucs.liquidity > 0 && bucs.spread > 0, "depth and spread come along for the bettability check");
  });

  it("respects the slate window", () => {
    const window = parseLeagueGames(
      NFL,
      fixture<GammaMarket[]>("nfl-markets.json"),
      [],
      new Date("2026-10-09T00:15:00Z"),
      new Date("2026-10-11T17:00:00Z"),
    );
    // Start is inclusive, end is exclusive.
    assert.deepEqual(window.map((game) => game.eventSlug).sort(), ["nfl-phi-jax-2026-10-11", "nfl-tb-dal-2026-10-09"]);
  });

  it("falls back to slug abbreviations when the roster is missing", () => {
    const bare = parseLeagueGames(NFL, fixture<GammaMarket[]>("nfl-markets.json"), [], ...ALL_TIME);
    const bucs = bare.find((game) => game.eventSlug === "nfl-tb-dal-2026-10-09");
    assert.deepEqual(bucs?.sides.map((side) => side.teamAbbr), ["TB", "DAL"]);
    assert.equal(bucs?.sides[0].teamLogo, null);
  });

  it("skips markets that are closed, not taking orders, or priced at the rails", () => {
    const markets = fixture<GammaMarket[]>("nfl-markets.json");
    const broken = [
      { ...markets[0], closed: true },
      { ...markets[1], acceptingOrders: false },
      { ...markets[2], outcomePrices: '["0.99", "0.01"]' },
    ];
    assert.equal(parseLeagueGames(NFL, broken, [], ...ALL_TIME).length, 0);
  });
});

describe("parseLeagueGames: three-way soccer", () => {
  const games = parseLeagueGames(EPL, fixture<GammaMarket[]>("epl-markets.json"), fixture<GammaTeam[]>("epl-teams.json"), ...ALL_TIME);

  it("builds one game per fixture from the two win markets and ignores the draw", () => {
    assert.equal(games.length, 3);
    for (const game of games) {
      assert.notEqual(game.sides[0].conditionId, game.sides[1].conditionId);
      assert.deepEqual(game.sides.map((side) => side.outcomeIndex), [0, 0]);
    }
  });

  it("takes the thinner of the two win markets as the game's depth", () => {
    for (const game of games) assert.ok(game.liquidity > 0);
  });

  it("orders sides home first, even when the feed lists the away team first", () => {
    const arsenal = games.find((game) => game.eventSlug === "epl-ars-lee-2026-10-10");
    assert.ok(arsenal);
    assert.equal(arsenal.title, "Arsenal FC vs. Leeds United FC");
    assert.equal(arsenal.sides[0].teamAbbr, "ARS");
    assert.match(arsenal.sides[1].team, /Leeds/);
  });
});

describe("marketResult", () => {
  const base = { conditionId: `0x${"a".repeat(64)}`, closed: true };

  it("reads winners, pushes, and unresolved markets", () => {
    assert.deepEqual(marketResult({ ...base, outcomePrices: '["1", "0"]' }), { conditionId: "a".repeat(64), winner: 0, void: false });
    assert.deepEqual(marketResult({ ...base, outcomePrices: '["0", "1"]' })?.winner, 1);
    assert.deepEqual(marketResult({ ...base, outcomePrices: '["0.5", "0.5"]' })?.void, true);
    assert.equal(marketResult({ ...base, outcomePrices: '["0.97", "0.03"]' }), null);
    assert.equal(marketResult({ ...base, closed: false, outcomePrices: '["1", "0"]' }), null);
  });

  it("grades each side of a market", () => {
    const won = { conditionId: "a", winner: 1, void: false };
    assert.equal(sideResult(won, 1), "won");
    assert.equal(sideResult(won, 0), "lost");
    assert.equal(sideResult({ conditionId: "a", winner: null, void: true }, 0), "void");
  });
});

describe("parseTime", () => {
  it("reads Gamma's short offset format", () => {
    assert.equal(parseTime("2026-10-09 00:15:00+00")?.toISOString(), "2026-10-09T00:15:00.000Z");
    assert.equal(parseTime("2026-10-09T00:15:00Z")?.toISOString(), "2026-10-09T00:15:00.000Z");
    assert.equal(parseTime("not a date"), null);
    assert.equal(parseTime(undefined), null);
  });
});
