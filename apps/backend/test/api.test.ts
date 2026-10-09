/**
 * End-to-end API and lifecycle tests against a real Postgres database.
 * Set TEST_DATABASE_URL (a throwaway database; tables are truncated) to run.
 * Network calls to Gamma and CoinGecko are stubbed.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { ed25519 } from "@noble/curves/ed25519";
import { Keypair, PublicKey } from "@solana/web3.js";
import { RANDOM_SAMPLES, ballotMessage, nameMessage, readMessage, sampleCommit, sampleTimes } from "@dao-bet/shared";

const url = process.env.TEST_DATABASE_URL;
// These tests truncate every table, so only ever point them at a database named for testing.
const skip = !url
  ? "TEST_DATABASE_URL is not set"
  : !/test/i.test(new URL(url).pathname)
    ? "TEST_DATABASE_URL must name a test database (its name has to contain \"test\")"
    : false;
if (url) process.env.DATABASE_URL = url;

type App = { request: (path: string, init?: RequestInit) => Response | Promise<Response> };

const HOUR = 3_600_000;
const A = "test:aaaaaaaa-0000-4000-8000-000000000001";
const B = "test:bbbbbbbb-0000-4000-8000-000000000002";
const C = "test:cccccccc-0000-4000-8000-000000000003";
const cid = (n: number) => n.toString(16).padStart(64, "0");
/** A board's room shares, to two decimals, as a reader sees them. The numbers themselves are unrounded. */
const shares = (view: { proposals: { crowd: number }[] }) => view.proposals.map((proposal) => Math.round(proposal.crowd * 100) / 100);
/** The site a read proof is signed for. It is in SITE_HOSTS for the test run. */
const SITE = "localhost:3000";
const D = "test:dddddddd-0000-4000-8000-000000000004";

/** Resolved markets the stubbed Gamma will report, keyed by bare condition id. */
const resolved = new Map<string, [string, string]>();
/** Live prices the stubbed Gamma will report for markets that haven't resolved. */
const quotes = new Map<string, [string, string]>();
/** Every outside price/trade lookup the line chart made, to check nothing off the slate is fetched. */
const lookups: string[] = [];
/** Unix seconds at the start of the hour, `hours` ago. */
const hourAgo = (hours: number) => Math.floor(Date.now() / 3_600_000 - hours) * 3600;

describe("api", { skip, concurrency: false }, () => {
  let app: App;
  let prisma: typeof import("../src/db").prisma;
  let tick: typeof import("../src/jobs/tick").tick;
  let invalidateScoreboard: () => void;
  const realFetch = globalThis.fetch;

  let caller = 0;
  /** Each call looks like a different client so the address backstop never trips by accident. */
  const call = async (path: string, body?: unknown, ip = `10.0.${caller >> 8}.${(caller += 1) & 255}`, headers: Record<string, string> = {}) => {
    const response = await app.request(
      path,
      body === undefined
        ? { headers: { "x-forwarded-for": ip, ...headers } }
        : { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json", "x-forwarded-for": ip, ...headers } },
    );
    return { status: response.status, json: (await response.json()) as any };
  };

  before(async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const target = new URL(String(input));
      if (target.hostname === "api.coingecko.com") return Response.json({ solana: { usd: 100 } });
      if (target.hostname === "site.api.espn.com") return Response.json({ sports: [{ leagues: [{ teams: [] }] }] });
      if (target.hostname === "clob.polymarket.com" && target.pathname === "/prices-history") {
        lookups.push(`history:${target.searchParams.get("market")}`);
        return Response.json({ history: [{ t: hourAgo(3), p: 0.5 }, { t: hourAgo(1), p: 0.44 }] });
      }
      if (target.hostname === "data-api.polymarket.com" && target.pathname === "/trades") {
        lookups.push(`trades:${target.searchParams.get("market")}`);
        // Two fills in one hour, one the hour before, and one from last month that's out of range.
        return Response.json([
          { size: 100, price: 0.5, timestamp: hourAgo(1) + 60 },
          { size: 10, price: 0.4, timestamp: hourAgo(1) + 120 },
          { size: 20, price: 0.5, timestamp: hourAgo(2) + 60 },
          { size: 999, price: 0.5, timestamp: hourAgo(24 * 30) },
        ]);
      }
      if (target.pathname === "/sports") return Response.json([]);
      if (target.pathname === "/teams") return Response.json([]);
      if (target.pathname === "/markets") {
        const ids = target.searchParams.getAll("condition_ids").map((id) => id.replace(/^0x/, ""));
        return Response.json(
          ids.flatMap((id) => {
            const prices = resolved.get(id);
            if (prices) return [{ conditionId: `0x${id}`, closed: true, outcomePrices: JSON.stringify(prices) }];
            const quote = quotes.get(id);
            return quote ? [{ conditionId: `0x${id}`, closed: false, outcomePrices: JSON.stringify(quote) }] : [];
          }),
        );
      }
      throw new Error(`unexpected fetch ${target}`);
    }) as typeof fetch;
    ({ prisma } = await import("../src/db"));
    ({ tick } = await import("../src/jobs/tick"));
    const api = await import("../src/api");
    app = api.createApp();
    invalidateScoreboard = api.invalidateScoreboard;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    resolved.clear();
    quotes.clear();
    await prisma.$executeRawUnsafe('TRUNCATE "Round", "Voter" RESTART IDENTITY CASCADE');
    invalidateScoreboard();
  });

  /** An open round with `games` two-sided games that kick off an hour after the close. */
  async function seedRound(id: number, games: number, endTs = new Date(Date.now() + HOUR)) {
    await prisma.round.create({
      data: {
        id,
        status: "open",
        startTs: new Date(Date.now() - 24 * HOUR),
        endTs,
        treasuryLamports: "18400000000",
        dailyFeeLamports: "1000000000",
        proposals: {
          create: Array.from({ length: games * 2 }, (_, index) => ({
            index,
            game: index >> 1,
            sport: "nfl" as const,
            league: "nfl",
            leagueName: "NFL",
            eventSlug: `game-${id}-${index >> 1}`,
            title: `Home ${index >> 1} vs. Away ${index >> 1}`,
            conditionId: cid(id * 100 + (index >> 1)),
            outcomeIndex: index & 1,
            tokenId: `tok-${index}`,
            team: `Team${index}`,
            teamAbbr: `T${index}`,
            opponent: `Team${index ^ 1}`,
            gameStart: new Date(endTs.getTime() + HOUR),
            price: index & 1 ? 0.6 : 0.4,
            polymarketUrl: "https://polymarket.com",
          })),
        },
      },
    });
  }

  /**
   * Bring a closed round's games to their lead time so its lines get bought at
   * the quoted prices (the lock prices unless a test moves them), then start them.
   */
  async function fillLines(roundId: number, games: number) {
    for (let game = 0; game < games; game += 1) {
      const id = cid(roundId * 100 + game);
      if (!quotes.has(id)) quotes.set(id, ["0.4", "0.6"]);
    }
    await prisma.proposal.updateMany({ where: { roundId }, data: { gameStart: new Date(Date.now() + 10 * 60_000) } });
    await tick();
    quotes.clear();
    await prisma.proposal.updateMany({ where: { roundId }, data: { gameStart: new Date(Date.now() - 24 * HOUR) } });
  }

  it("validates ballots", async () => {
    await seedRound(1, 3);
    const bad = [
      [{ voter: "nope", allocations: { 0: 100 } }, 400],
      [{ voter: A, allocations: { 0: 60, 2: 30 } }, 400],
      [{ voter: A, allocations: { 0: 50, 1: 50 } }, 400],
      [{ voter: A, allocations: { 0: 50.5, 2: 49.5 } }, 400],
      [{ voter: A, allocations: { 0: 150, 2: -50 } }, 400],
      [{ voter: A, allocations: { 99: 100 } }, 400],
      [{ voter: A, allocations: "lots" }, 400],
      [null, 400],
    ] as const;
    for (const [body, status] of bad) {
      assert.equal((await call("/ballot", body)).status, status, JSON.stringify(body));
    }
    assert.equal((await call("/ballot", { voter: A, allocations: { 0: 60, 3: 40, 4: 0 } })).status, 200);
  });

  it("leaves a game that starts at the lock off the open board and refuses picks on it", async () => {
    await seedRound(1, 3);
    const { endTs } = await prisma.round.findUniqueOrThrow({ where: { id: 1 } });
    // Game 2 kicks off exactly at the lock, so the close could never bet it.
    await prisma.proposal.updateMany({ where: { roundId: 1, game: 2 }, data: { gameStart: endTs } });

    const board = (await call("/rounds/current")).json;
    assert.deepEqual([...new Set(board.proposals.map((proposal: { game: number }) => proposal.game))], [0, 1]);

    const refused = await call("/ballot", { voter: A, allocations: { 4: 100 } });
    assert.equal(refused.status, 400);
    assert.match(refused.json.error, /no longer open for picks/);
    assert.equal((await call("/ballot", { voter: A, allocations: { 0: 60, 2: 40 } })).status, 200);
  });

  it("averages the crowd, replaces a revote, and keeps ballots private", async () => {
    await seedRound(1, 3);
    await call("/ballot", { voter: A, allocations: { 0: 100 } });
    await call("/ballot", { voter: A, allocations: { 0: 60, 2: 40 } });
    const hidden = (await call("/ballot", { voter: B, allocations: { 1: 50, 2: 50 } })).json;
    assert.equal(hidden.voters, 2);
    assert.equal(hidden.roomShown, false, "two pickers don't open the room");
    assert.deepEqual(
      shares(hidden),
      [0, 0, 0, 0, 0, 0],
      "one picker's card can't be read off the room",
    );
    const view = (await call("/ballot", { voter: D, allocations: { 0: 100 } })).json;
    assert.equal(view.roomShown, true, "three pickers open the room");
    assert.deepEqual(
      shares(view),
      [53.33, 16.67, 30, 0, 0, 0],
    );
    const ballot = (await call(`/ballot?voter=${A}`)).json;
    assert.deepEqual(ballot.allocations, { "0": 60, "2": 40 });
    assert.equal((await call(`/ballot?voter=${C}`)).json.savedAt, null);
    const board = JSON.stringify((await call(`/leaderboard?voter=${A}`)).json);
    assert.ok(!board.includes("aaaaaaaa"), "leaderboard must not leak voter ids");
  });

  it("refuses ballots once the form has closed", async () => {
    await seedRound(1, 2, new Date(Date.now() - 1000));
    assert.equal((await call("/ballot", { voter: A, allocations: { 0: 100 } })).status, 409);
  });

  it("runs a whole day: close, book, real results, settlement, leaderboard", async () => {
    await seedRound(1, 3);
    await call("/ballot", { voter: A, allocations: { 0: 50, 2: 30, 4: 20 } });
    await call("/ballot", { voter: B, allocations: { 0: 40, 3: 60 } });
    await call("/ballot", { voter: C, allocations: { 1: 10, 2: 90 } });
    // Crowd: 0 → 30, 1 → 3.33, 2 → 40, 3 → 20, 4 → 6.67. Game 1 goes to side 2.
    await prisma.round.update({ where: { id: 1 }, data: { endTs: new Date(Date.now() - 1000) } });
    await tick();
    assert.equal((await call("/rounds/1")).json.status, "executed");
    assert.deepEqual((await call("/rounds/1")).json.bets.map((bet: { filled: boolean }) => bet.filled), [false, false]);

    // Lines are bought shortly before their games, then a day later Polymarket resolves them.
    await fillLines(1, 3);
    assert.deepEqual((await call("/rounds/1")).json.bets.map((bet: { filled: boolean }) => bet.filled), [true, true]);
    resolved.set(cid(100), ["1", "0"]); // side 0 wins
    resolved.set(cid(101), ["1", "0"]); // side 2 wins
    resolved.set(cid(102), ["0.5", "0.5"]); // push
    await tick();

    const round = (await call("/rounds/1")).json;
    assert.equal(round.status, "settled");
    assert.equal(round.solUsd, 100);
    assert.deepEqual(round.bets.map((bet: { index: number }) => bet.index), [2, 0]);
    assert.deepEqual(round.bets.map((bet: { status: string }) => bet.status), ["won", "won"]);
    const stakes = round.bets.map((bet: { stakeLamports: string }) => BigInt(bet.stakeLamports));
    assert.equal(stakes[0] + stakes[1], 1_000_000_000n);
    // $100 staked at 40¢: every line wins 2.5x.
    assert.equal(round.stakeUsdc, "100000000");
    const stakeSum = round.bets.reduce((sum: bigint, bet: { stakeUsdc: string }) => sum + BigInt(bet.stakeUsdc), 0n);
    assert.equal(stakeSum, 100_000_000n);
    // Both lines won at 40¢, so $100 came back as $250 (less a unit or two of truncation).
    const returned = round.bets.reduce((sum: bigint, bet: { payoutUsdc: string }) => sum + BigInt(bet.payoutUsdc), 0n);
    assert.ok(250_000_000n - returned <= 2n, String(returned));
    // Holders get 90% of the winnings; the other 10% goes back to the treasury.
    const settled = await prisma.round.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(BigInt(settled.payoutUsdc) + BigInt(settled.carryOutUsdc), returned);
    // Split line by line, so the total can sit a unit under 90% of the sum.
    assert.ok((returned * 9n) / 10n - BigInt(settled.payoutUsdc) <= 2n, settled.payoutUsdc);
    assert.deepEqual(round.proposals.map((proposal: { result: string }) => proposal.result), ["won", "lost", "won", "lost", "void", "void"]);

    const { rows } = (await call(`/leaderboard?voter=${C}`)).json;
    assert.deepEqual(
      rows.map((row: { score: number; isYou: boolean }) => [row.score, row.isYou]),
      // A: 50 and 30 points on 40¢ winners (+75, +45), 20 on a push. B: +60 then -60. C: -10 then +135.
      [[125, true], [120, false], [0, false]],
    );
    const me = (await call(`/me?voter=${A}`)).json;
    assert.equal(me.rank, 2);
    assert.equal(me.rounds[0].score, 120);

    const stats = (await call("/stats")).json;
    assert.deepEqual([stats.rounds, stats.linesWon, stats.linesLost, stats.pickers], [1, 2, 0, 3]);

    const treasury = (await call("/treasury")).json;
    // Day 1 is graded; the next day already open shows its planned bet, not a result.
    assert.deepEqual(treasury.days.map((day: { status: string }) => day.status), ["settled", "open"]);
    assert.deepEqual(
      [treasury.days[0].roundId, treasury.days[0].lines, treasury.days[0].won, treasury.days[0].lost, treasury.days[0].pending],
      [1, 2, 2, 0, 0],
    );
    assert.equal(treasury.days[0].returnedUsdc, returned.toString());
    assert.equal(treasury.totals.stakedUsdc, "100000000");
    assert.equal(treasury.totals.returnedUsdc, returned.toString());
    assert.equal(treasury.totals.toHoldersUsdc, settled.payoutUsdc);
    assert.equal(treasury.totals.toTreasuryUsdc, settled.carryOutUsdc);
    assert.deepEqual([treasury.totals.winningDays, treasury.totals.gradedDays], [1, 1]);
    assert.equal(treasury.totals.avgWinMultiple, 2.5);
    assert.deepEqual(
      treasury.sports.map((row: { sport: string; won: number }) => [row.sport, row.won]),
      [["nfl", 2]],
    );

    // The treasury's 10% rides on the next day that closes, on top of that day's fees.
    // Before anything closes, the open round already shows the 10% waiting to ride on it.
    assert.equal((await call("/rounds/current")).json.carryUsdc, settled.carryOutUsdc);
    assert.equal((await call("/treasury")).json.carryUsdc, settled.carryOutUsdc);
    // (The tick already opened round 2, with no games, so the next real day here is round 3.)
    await seedRound(3, 2, new Date(Date.now() + HOUR));
    await call("/ballot", { voter: A, allocations: { 0: 100 } });
    await prisma.round.update({ where: { id: 3 }, data: { endTs: new Date(Date.now() - 1000) } });
    await tick();
    const next = await prisma.round.findUniqueOrThrow({ where: { id: 3 }, include: { bets: true } });
    assert.equal(next.carryInUsdc, settled.carryOutUsdc);
    assert.equal(BigInt(next.stakeUsdc), 100_000_000n + BigInt(settled.carryOutUsdc));
    assert.equal(next.bets.reduce((sum, bet) => sum + BigInt(bet.stakeUsdc), 0n), BigInt(next.stakeUsdc));
    assert.equal((await prisma.round.findUniqueOrThrow({ where: { id: 1 } })).carriedIntoId, 3, "and is picked up only once");
    assert.equal((await call("/rounds/3")).json.carryUsdc, settled.carryOutUsdc);
    assert.equal((await call("/treasury")).json.carryUsdc, "0", "nothing is left waiting once it's picked up");
  });

  it("leaves games that already started out of a late close", async () => {
    await seedRound(1, 2);
    await call("/ballot", { voter: A, allocations: { 0: 60, 2: 40 } });
    // The keeper was down: the close passed and game 0 kicked off before anyone booked it.
    await prisma.round.update({ where: { id: 1 }, data: { endTs: new Date(Date.now() - 2 * HOUR) } });
    await prisma.proposal.updateMany({ where: { roundId: 1, game: 0 }, data: { gameStart: new Date(Date.now() - HOUR) } });
    await tick();
    const round = (await call("/rounds/1")).json;
    assert.equal(round.status, "executed");
    assert.deepEqual(round.bets.map((bet: { index: number }) => bet.index), [2]);
  });

  it("sits out a line the market turned on after the lock, and refunds its stake", async () => {
    await seedRound(1, 2);
    await call("/ballot", { voter: A, allocations: { 0: 60, 2: 40 } });
    await prisma.round.update({ where: { id: 1 }, data: { endTs: new Date(Date.now() - 1000) } });
    await tick();
    // Before game 0, its pick's star is ruled out: 40¢ to 30¢. Game 1 drifts a cent the other way.
    quotes.set(cid(100), ["0.3", "0.7"]);
    quotes.set(cid(101), ["0.41", "0.59"]);
    await prisma.proposal.updateMany({ where: { roundId: 1, game: 0 }, data: { gameStart: new Date(Date.now() + 10 * 60_000) } });
    // Game 1 is still hours away, so it isn't bought yet.
    await prisma.proposal.updateMany({ where: { roundId: 1, game: 1 }, data: { gameStart: new Date(Date.now() + 3 * HOUR) } });
    await tick();
    let bets = (await call("/rounds/1")).json.bets as { index: number; status: string; filled: boolean; entryPrice: number; stakeUsdc: string; payoutUsdc: string }[];
    const moved = bets.find((bet) => bet.index === 0)!;
    assert.deepEqual([moved.status, moved.filled, moved.payoutUsdc], ["skipped", false, moved.stakeUsdc]);
    assert.deepEqual([bets.find((bet) => bet.index === 2)!.filled], [false]);

    await prisma.proposal.updateMany({ where: { roundId: 1, game: 1 }, data: { gameStart: new Date(Date.now() + 10 * 60_000) } });
    await tick();
    bets = (await call("/rounds/1")).json.bets;
    const bought = bets.find((bet) => bet.index === 2)!;
    assert.deepEqual([bought.filled, bought.entryPrice], [true, 0.41], "bought at the price just before the game");
    quotes.clear();

    await prisma.proposal.updateMany({ where: { roundId: 1 }, data: { gameStart: new Date(Date.now() - 24 * HOUR) } });
    resolved.set(cid(100), ["1", "0"]); // the skipped pick won anyway; it was never bought
    resolved.set(cid(101), ["0", "1"]);
    await tick();
    const round = (await call("/rounds/1")).json;
    assert.equal(round.status, "settled");
    // No line won, so holders get nothing; the skipped line's stake goes back to the treasury.
    assert.equal(round.payoutUsdc, "0");
    assert.equal((await prisma.round.findUniqueOrThrow({ where: { id: 1 } })).carryOutUsdc, moved.stakeUsdc);
    const { days } = (await call("/treasury")).json;
    assert.deepEqual([days[0].won, days[0].lost, days[0].skipped], [0, 1, 1]);
  });

  it("charts a slate game's line and volume, and nothing off the slate", async () => {
    await seedRound(1, 2);
    lookups.length = 0;
    const { status, json } = await call("/rounds/1/games/0/history");
    assert.equal(status, 200);
    assert.deepEqual(json.sides.map((side: { index: number; points: unknown[] }) => [side.index, side.points.length]), [[0, 2], [1, 2]]);
    // $50 + $4 in the last full hour, $10 the hour before; last month's trade is outside the week.
    assert.deepEqual(json.volume, [
      { t: hourAgo(2), usd: 10 },
      { t: hourAgo(1), usd: 54 },
    ]);
    assert.deepEqual(lookups.sort(), ["history:tok-0", "history:tok-1", `trades:0x${cid(100)}`]);
    assert.equal((await call("/rounds/1/games/9/history")).status, 404);
    assert.equal((await call("/rounds/99/games/0/history")).status, 404);
    assert.equal((await call("/rounds/x/games/0/history")).status, 404);
  });

  it("lets a signed wallet pick before the token exists, counting it once", async () => {
    await seedRound(1, 2);
    const wallet = Keypair.generate();
    const allocations = { "0": 100 };
    const signedAt = new Date().toISOString();
    const signature = Buffer.from(ed25519.sign(new TextEncoder().encode(ballotMessage({ roundId: 1, allocations, signedAt, site: SITE })), wallet.secretKey.slice(0, 32))).toString("base64");
    const saved = await call("/ballot", { voter: wallet.publicKey.toBase58(), allocations, signedAt, site: SITE, signature });
    assert.equal(saved.status, 200);
    assert.equal((await call(`/ballot?voter=${wallet.publicKey.toBase58()}`)).json.weight, "1");
    // A bad signature is still refused.
    const forged = await call("/ballot", { voter: Keypair.generate().publicKey.toBase58(), allocations, signedAt, site: SITE, signature });
    assert.equal(forged.status, 401);
  });

  it("shows a wallet's open picks only to a wallet that signed a read, and closed days to everyone", async () => {
    await seedRound(1, 2);
    await call("/ballot", { voter: A, allocations: { 0: 100 } });
    const wallet = Keypair.generate();
    const voter = wallet.publicKey.toBase58();
    const allocations = { "0": 100 };
    const signedAt = new Date().toISOString();
    const sign = (keys: Keypair, at: string, site = SITE) =>
      Buffer.from(ed25519.sign(new TextEncoder().encode(readMessage({ voter, signedAt: at, site })), keys.secretKey.slice(0, 32))).toString("base64");
    await call("/ballot", { voter, allocations, signedAt, site: SITE, signature: Buffer.from(ed25519.sign(new TextEncoder().encode(ballotMessage({ roundId: 1, allocations, signedAt, site: SITE })), wallet.secretKey.slice(0, 32))).toString("base64") });
    const query = `?${new URLSearchParams({ voter }).toString()}`;
    // A read proof travels in headers, the way the web app sends it.
    const proofHeaders = (proof: { signedAt: string; signature: string; site?: string }) => ({
      "x-lockroom-read-at": proof.signedAt,
      "x-lockroom-read-signature": proof.signature,
      "x-lockroom-read-site": proof.site ?? SITE,
    });

    // Picks stay private while the day is open: no signature, a stranger's signature, or a stale one all see nothing.
    assert.equal((await call(`/ballot${query}`)).json.allocations, null);
    // Today's card isn't listed at all without a read, and the request can't tell whether this wallet filed one.
    const unread = (await call(`/me${query}`)).json;
    assert.deepEqual([unread.rounds, unread.openDayHidden], [[], true]);
    const stranger = Keypair.generate();
    const forged = { signedAt, signature: Buffer.from(ed25519.sign(new TextEncoder().encode(readMessage({ voter, signedAt, site: SITE })), stranger.secretKey.slice(0, 32))).toString("base64") };
    assert.equal((await call(`/ballot${query}`, undefined, undefined, proofHeaders(forged))).json.allocations, null);
    const old = new Date(Date.now() - 2 * 24 * HOUR).toISOString();
    assert.equal((await call(`/ballot${query}`, undefined, undefined, proofHeaders({ signedAt: old, signature: sign(wallet, old) }))).json.allocations, null);

    // The wallet's own signed read shows its picks.
    const mine = { signedAt, signature: sign(wallet, signedAt) };
    assert.deepEqual((await call(`/ballot${query}`, undefined, undefined, proofHeaders(mine))).json.allocations, allocations);
    // A proof signed for another site is refused, even though the wallet really signed it.
    const elsewhere = sign(wallet, signedAt, "evil.example");
    const onOtherSite = proofHeaders({ signedAt, signature: elsewhere, site: "evil.example" });
    assert.equal((await call(`/ballot${query}`, undefined, undefined, onOtherSite)).json.allocations, null, "a proof for another site is refused");
    const read = (await call(`/me${query}`, undefined, undefined, proofHeaders(mine))).json;
    assert.equal(read.rounds[0].picks.length, 1);
    assert.equal(read.openDayHidden, false);

    // Practice browsers keep their secret id and see their own picks as before.
    assert.deepEqual((await call(`/ballot?voter=${A}`)).json.allocations, { "0": 100 });

    // Once the day locks, its picks are public like the cards.
    await prisma.round.update({ where: { id: 1 }, data: { status: "executed" } });
    assert.equal((await call(`/me${query}`)).json.rounds[0].picks.length, 1);
  });

  it("limits how often one visitor can ask the chain for claims", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 61; attempt += 1) statuses.push((await call("/claim", undefined, "203.0.113.99")).status);
    assert.equal(statuses.filter((status) => status === 200).length, 60);
    assert.equal(statuses.at(-1), 429);
  });

  it("limits request size and write rate", async () => {
    await seedRound(1, 2);
    assert.equal((await call("/voter/name", JSON.stringify({ voter: A, name: "x".repeat(10_000) }))).status, 413);
    // The tight limit follows the voter, even when every request arrives from the same proxy address.
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 32; attempt += 1) {
      statuses.push((await call("/voter/name", { voter: "test:5ba11ed0-0000-4000-8000-00000000000f", name: "Spam" }, "127.0.0.1")).status);
    }
    assert.equal(statuses.filter((status) => status === 200).length, 30);
    assert.equal(statuses.at(-1), 429);
    // Someone else behind the same proxy is unaffected.
    assert.equal((await call("/voter/name", { voter: B, name: "Fresh" }, "127.0.0.1")).status, 200);
  });

  it("cancels a day where nothing clears the floor", async () => {
    await seedRound(1, 2, new Date(Date.now() - 1000));
    await tick();
    assert.equal((await call("/rounds/1")).json.status, "cancelled");
  });

  it("shows today's bet at the pot it will place, still running, and nets nothing until it grades", async () => {
    await seedRound(1, 2);
    const { days, totals } = (await call("/treasury")).json;
    // One SOL of daily fee at $100 a SOL: the open day's bet is $100 before anything is placed.
    assert.deepEqual(days.map((day: { roundId: number; status: string; stakeUsdc: string }) => [day.roundId, day.status, day.stakeUsdc]), [[1, "open", "100000000"]]);
    assert.deepEqual([totals.stakedUsdc, totals.gradedDays], ["0", 0]);
  });

  it("renames a voter and rejects bad names", async () => {
    assert.equal((await call("/voter/name", { voter: A, name: "Night Owl" })).json.name, "Night Owl");
    assert.equal((await call("/voter/name", { voter: A, name: "<b>" })).status, 400);
    assert.equal((await call(`/ballot?voter=${A}`)).json.name, "Night Owl");
  });

  describe("signed wallet cards", () => {
    const whale = Keypair.generate();
    const minnow = Keypair.generate();
    const outsider = Keypair.generate();
    const dove = Keypair.generate();
    const sign = (keypair: Keypair, text: string) =>
      Buffer.from(ed25519.sign(new TextEncoder().encode(text), keypair.secretKey.slice(0, 32))).toString("base64");
    const card = (keypair: Keypair, allocations: Record<string, number>, signedAt = new Date().toISOString(), roundId = 1) => ({
      voter: keypair.publicKey.toBase58(),
      allocations,
      signedAt,
      site: SITE,
      signature: sign(keypair, ballotMessage({ roundId, allocations, signedAt, site: SITE })),
    });

    async function seedSnapshot() {
      await seedRound(1, 2);
      await prisma.holderSnapshot.createMany({
        data: [
          { roundId: 1, wallet: whale.publicKey.toBase58(), amount: "300" },
          { roundId: 1, wallet: minnow.publicKey.toBase58(), amount: "100" },
        ],
      });
    }

    it("accepts only a fresh, matching signature from a snapshot holder", async () => {
      await seedSnapshot();
      const good = card(whale, { "0": 100 });
      assert.equal((await call("/ballot", { ...good, signature: undefined })).status, 401);
      assert.equal((await call("/ballot", { ...good, allocations: { "1": 100 } })).status, 401, "signature over other picks");
      assert.equal((await call("/ballot", { ...good, signature: sign(minnow, "anything") })).status, 401, "someone else's key");
      const stale = new Date(Date.now() - 11 * 60_000).toISOString();
      assert.equal((await call("/ballot", card(whale, { "0": 100 }, stale))).status, 401, "too old");
      assert.equal((await call("/ballot", card(outsider, { "0": 100 }))).status, 403, "not in the snapshot");
      assert.equal((await call("/ballot", card(whale, { "0": 100 }, undefined, 2))).status, 401, "signed for another round");
      assert.equal((await call("/ballot", good)).status, 200);
    });

    it("charges a wallet's budget only for signed writes, so junk can't lock a real wallet out", async () => {
      await seedSnapshot();
      // Anyone can name the whale in a request. Forty unsigned attempts must not stop its real card.
      const junk = { voter: whale.publicKey.toBase58(), allocations: { "0": 100 }, signedAt: new Date().toISOString(), signature: "junk" };
      const junkStatuses = [];
      for (let attempt = 0; attempt < 40; attempt += 1) junkStatuses.push((await call("/ballot", junk)).status);
      assert.deepEqual([...new Set(junkStatuses)], [401]);
      assert.equal((await call("/ballot", card(whale, { "0": 100 }))).status, 200);
    });

    it("holds a verified wallet to its own budget of signed writes a minute", async () => {
      await seedSnapshot();
      // A fresh key: its writes verify but it isn't in the snapshot, so each one is a 403 until the budget runs out.
      const fresh = Keypair.generate();
      const statuses = [];
      for (let attempt = 0; attempt < 32; attempt += 1) statuses.push((await call("/ballot", card(fresh, { "0": 100 }))).status);
      assert.equal(statuses.filter((status) => status === 403).length, 30);
      assert.equal(statuses.at(-1), 429);
    });

    it("refuses a card or a rename signed for a site we don't serve", async () => {
      await seedSnapshot();
      const signedAt = new Date().toISOString();
      const allocations = { "0": 100 };
      const card = { voter: whale.publicKey.toBase58(), allocations, signedAt, site: "evil.example", signature: sign(whale, ballotMessage({ roundId: 1, allocations, signedAt, site: "evil.example" })) };
      assert.equal((await call("/ballot", card)).status, 401, "a card signed on another site");
      const rename = { voter: whale.publicKey.toBase58(), name: "Fox", signedAt, site: "evil.example", signature: sign(whale, nameMessage({ name: "Fox", signedAt, site: "evil.example" })) };
      assert.equal((await call("/voter/name", rename)).status, 401, "a rename signed on another site");
    });

    it("answers a request without a read the same way whether or not the wallet picked today", async () => {
      await seedRound(1, 2);
      const picked = Keypair.generate();
      const idle = Keypair.generate();
      const allocations = { "0": 100 };
      const signedAt = new Date().toISOString();
      const signature = sign(picked, ballotMessage({ roundId: 1, allocations, signedAt, site: SITE }));
      assert.equal((await call("/ballot", { voter: picked.publicKey.toBase58(), allocations, signedAt, site: SITE, signature })).status, 200);
      const ask = async (keys: Keypair) => {
        const me = (await call(`/me?voter=${keys.publicKey.toBase58()}`)).json;
        return { rounds: me.rounds, openDayHidden: me.openDayHidden };
      };
      assert.deepEqual(await ask(picked), await ask(idle));
      assert.deepEqual(await ask(idle), { rounds: [], openDayHidden: true });
    });

    it("never lets a rename signed earlier replace a newer one", async () => {
      const older = new Date(Date.now() - 60_000).toISOString();
      const newer = new Date().toISOString();
      const rename = (name: string, signedAt: string) => ({
        voter: whale.publicKey.toBase58(),
        name,
        signedAt,
        site: SITE,
        signature: sign(whale, nameMessage({ name, signedAt, site: SITE })),
      });
      assert.equal((await call("/voter/name", rename("Newer Name", newer))).status, 200);
      assert.equal((await call("/voter/name", rename("Older Name", older))).status, 409, "a replayed older rename");
      assert.equal((await call(`/me?voter=${whale.publicKey.toBase58()}`)).json.name, "Newer Name");
    });

    it("never lets an older signature overwrite a newer card", async () => {
      await seedSnapshot();
      const older = card(whale, { "0": 100 }, new Date(Date.now() - 60_000).toISOString());
      const newer = card(whale, { "2": 100 });
      assert.equal((await call("/ballot", newer)).status, 200);
      assert.equal((await call("/ballot", older)).status, 409);
      // Reading your own open picks takes a signed read from the wallet.
      const at = new Date().toISOString();
      const voter = whale.publicKey.toBase58();
      const signature = Buffer.from(ed25519.sign(new TextEncoder().encode(readMessage({ voter, signedAt: at, site: SITE })), whale.secretKey.slice(0, 32))).toString("base64");
      const proof = { "x-lockroom-read-at": at, "x-lockroom-read-signature": signature, "x-lockroom-read-site": SITE };
      assert.deepEqual((await call(`/ballot?voter=${voter}`, undefined, undefined, proof)).json.allocations, { "2": 100 });
    });

    it("weighs each card by snapshot balance and publishes every card after the lock", async () => {
      await seedSnapshot();
      await prisma.holderSnapshot.create({ data: { roundId: 1, wallet: dove.publicKey.toBase58(), amount: "100" } });
      await call("/ballot", card(whale, { "0": 100 }));
      const two = (await call("/ballot", card(minnow, { "1": 50, "2": 50 }))).json;
      assert.equal(two.roomShown, false, "two pickers keep the room hidden");
      // Three pickers open it: 300 and 100 on side 0, and 100 split across sides 1 and 2, out of 500 in all.
      const view = (await call("/ballot", card(dove, { "0": 100 }))).json;
      assert.equal(view.roomShown, true);
      assert.deepEqual(shares(view), [80, 10, 10, 0]);
      assert.equal(view.crowdWeight, 500);
      assert.equal((await call(`/ballot?voter=${minnow.publicKey.toBase58()}`)).json.weight, "100");

      assert.equal((await call("/rounds/1/cards")).status, 409, "cards stay unpublished while the form is open");
      await prisma.round.update({ where: { id: 1 }, data: { status: "executed" } });
      const { cards } = (await call("/rounds/1/cards")).json;
      assert.equal(cards.length, 3);
      for (const entry of cards) {
        const ok = ed25519.verify(Buffer.from(entry.signature, "base64"), new TextEncoder().encode(entry.message), new PublicKey(entry.voter).toBytes());
        assert.ok(ok, "every published card verifies against its wallet");
      }
    });

    it("only lets a wallet rename itself", async () => {
      const wallet = whale.publicKey.toBase58();
      assert.equal((await call("/voter/name", { voter: wallet, name: "Big Fish" })).status, 401);
      const signedAt = new Date().toISOString();
      const signed = { voter: wallet, name: "Big Fish", signedAt, site: SITE, signature: sign(whale, nameMessage({ name: "Big Fish", signedAt, site: SITE })) };
      assert.equal((await call("/voter/name", signed)).status, 200);
      assert.equal((await call("/voter/name", { ...signed, name: "Other Name" })).status, 401);
    });

    it("pays holders 90% of the winnings by balance, pickers and non-pickers alike", async () => {
      await seedSnapshot();
      await call("/ballot", card(minnow, { "0": 100 }));
      await prisma.round.update({ where: { id: 1 }, data: { endTs: new Date(Date.now() - 1000) } });
      await tick();
      await fillLines(1, 2);
      resolved.set(cid(100), ["1", "0"]);
      resolved.set(cid(101), ["1", "0"]);
      await tick();
      const round = await prisma.round.findUniqueOrThrow({ where: { id: 1 }, include: { bets: true } });
      assert.equal(round.status, "settled");
      const returned = round.bets.reduce((sum, bet) => sum + BigInt(bet.payoutUsdc), 0n);
      const payout = BigInt(round.payoutUsdc);
      assert.ok((returned * 9n) / 10n - payout <= 2n, String(payout));
      const whaleClaim = BigInt((await call(`/claim?wallet=${whale.publicKey.toBase58()}`)).json.claimableUsdc);
      const minnowClaim = BigInt((await call(`/claim?wallet=${minnow.publicKey.toBase58()}`)).json.claimableUsdc);
      assert.equal(whaleClaim + minnowClaim, payout);
      // The whale didn't pick and the minnow did; each gets exactly their 75% / 25% of the balance.
      assert.ok(whaleClaim - (payout * 3n) / 4n <= 1n && (payout * 3n) / 4n - whaleClaim <= 1n, String(whaleClaim));
      assert.ok(minnowClaim - payout / 4n <= 1n && payout / 4n - minnowClaim <= 1n, String(minnowClaim));
      const { totals } = (await call("/treasury")).json;
      assert.equal(BigInt(totals.toHoldersUsdc) + BigInt(totals.toTreasuryUsdc), returned);
    });
  });

  describe("balance checks", () => {
    const holder = Keypair.generate();
    const flipper = Keypair.generate();
    const latecomer = Keypair.generate();
    const sign = (keypair: Keypair, text: string) =>
      Buffer.from(ed25519.sign(new TextEncoder().encode(text), keypair.secretKey.slice(0, 32))).toString("base64");
    const file = (keypair: Keypair, allocations: Record<string, number>) => {
      const signedAt = new Date().toISOString();
      return call("/ballot", {
        voter: keypair.publicKey.toBase58(),
        allocations,
        signedAt,
        site: SITE,
        signature: sign(keypair, ballotMessage({ roundId: 1, allocations, signedAt, site: SITE })),
      });
    };
    const balances = (entries: [Keypair, bigint][]) => async () => new Map(entries.map(([keypair, amount]) => [keypair.publicKey.toBase58(), amount]));

    it("weighs each wallet by its lowest balance of the day, and reveals the schedule only after the lock", async () => {
      const holders = await import("../src/holders");
      await seedRound(1, 2);
      await holders.openHolderSnapshot(1, await balances([[holder, 300n], [flipper, 1_000n]])());

      const opened = (await call("/rounds/current")).json;
      assert.match(opened.sampleCommit, /^[0-9a-f]{64}$/);
      const hidden = (await call("/rounds/1/snapshot")).json;
      assert.equal(hidden.seed, null, "the seed stays secret while the form is open");
      assert.equal(hidden.times, null);
      assert.equal(hidden.holders, null);

      // Bought after the opening check: can't pick today.
      assert.equal((await file(latecomer, { "0": 100 })).status, 403);
      assert.equal((await file(holder, { "0": 100 })).status, 200);
      assert.equal((await file(flipper, { "2": 100 })).status, 200);
      assert.equal((await call("/rounds/current")).json.crowdWeight, 1_300);

      // Nothing is due before the first random check.
      const round = await prisma.round.findUniqueOrThrow({ where: { id: 1 } });
      assert.equal(await holders.takeDueChecks(1, balances([[holder, 300n]]), round.startTs.getTime()), 0);

      // The flipper dumps after filing; the first random check sees it and their card stops counting.
      const first = sampleTimes(round.sampleSeed, round.startTs.getTime(), round.endTs.getTime())[0];
      assert.equal(await holders.takeDueChecks(1, balances([[holder, 300n], [flipper, 0n]]), first), 1);
      const view = (await call("/rounds/current")).json;
      assert.equal(view.crowdWeight, 300);
      // One picker: the room stays hidden, so the balance drop shows in the weight, not in percentages.
      assert.equal(view.roomShown, false);
      assert.deepEqual(shares(view), [0, 0, 0, 0]);
      // Buying back in later doesn't restore the weight.
      assert.equal(await holders.takeDueChecks(1, balances([[holder, 300n], [flipper, 5_000n]]), round.endTs.getTime()), RANDOM_SAMPLES - 1);
      assert.equal((await file(flipper, { "2": 100 })).status, 403);

      // The holder trims at the close: their weight is that trimmed balance.
      assert.equal(await holders.takeClosingCheck(1, balances([[holder, 120n], [flipper, 5_000n]])), true);
      assert.equal(await holders.takeClosingCheck(1, balances([[holder, 0n]])), false, "the closing check runs once");

      await prisma.round.update({ where: { id: 1 }, data: { status: "executed" } });
      const audit = (await call("/rounds/1/snapshot")).json;
      assert.equal(sampleCommit(audit.seed), opened.sampleCommit, "the revealed seed matches the opening commitment");
      assert.deepEqual(
        audit.times,
        sampleTimes(audit.seed, round.startTs.getTime(), round.endTs.getTime()).map((time) => new Date(time).toISOString()),
      );
      assert.equal(audit.checksTaken, audit.checksTotal);
      const weights = Object.fromEntries(audit.holders.map((entry: { wallet: string; weight: string }) => [entry.wallet, entry.weight]));
      assert.equal(weights[holder.publicKey.toBase58()], "120");
      assert.equal(weights[flipper.publicKey.toBase58()], "0");
    });

    it("pays out by the day's lowest balance, so a flipper collects nothing", async () => {
      const holders = await import("../src/holders");
      const { roundDistribution } = await import("../src/payouts");
      await seedRound(1, 2);
      await holders.openHolderSnapshot(1, await balances([[holder, 300n], [flipper, 700n]])());
      await holders.takeClosingCheck(1, balances([[holder, 300n], [flipper, 0n]]));
      const tree = await roundDistribution(1, 1_000n);
      assert.deepEqual(tree?.entries.map((entry) => [entry.wallet, entry.share]), [[holder.publicKey.toBase58(), 1_000n]]);
    });
  });
});
