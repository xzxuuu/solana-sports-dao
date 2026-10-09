/**
 * The live keeper's follow-up (orders, redemption, withdrawal, distribution)
 * against a real Postgres database and a fake Polygon wallet, bridge, and
 * program. Set TEST_DATABASE_URL (a throwaway database; tables are truncated).
 */
import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { BN } from "@coral-xyz/anchor";
import { Keypair } from "@solana/web3.js";
import { OrderKilledError } from "../src/polymarket/clob";
import { TransferReverted } from "../src/polymarket/polygon";

const url = process.env.TEST_DATABASE_URL;
const skip = !url
  ? "TEST_DATABASE_URL is not set"
  : !/test/i.test(new URL(url).pathname)
    ? "TEST_DATABASE_URL must name a test database (its name has to contain \"test\")"
    : false;
if (url) process.env.DATABASE_URL = url;

const USDC = 1_000_000n;
/** Inside the lead time before a game, when its line gets bought. */
const SOON = 10 * 60_000;
const HOLDERS = [Keypair.generate().publicKey.toBase58(), Keypair.generate().publicKey.toBase58()];

/** Everything outside the database: one Polygon wallet, the bridge, and the program. */
function fakeWorld() {
  const world = {
    collateral: 0n,
    shares: new Map<string, bigint>(),
    orders: [] as { tokenId: string; units: bigint }[],
    failingTokens: new Set<string>(),
    /** Current price of each market's first outcome, by condition id. Lines lock at 50¢. */
    prices: new Map<string, number>(),
    limits: [] as number[],
    signed: new Map<string, { to: string; amount: bigint }>(),
    mined: new Set<string>(),
    /** What sendSigned does next: "send", "throw" (a crash after signing), or "stale". */
    sendQueue: [] as ("throw" | "stale" | "revert")[],
    /** Token ids whose order fills on Polymarket but whose reply is lost on the way back. */
    lostReplies: new Set<string>(),
    /** Buys the wallet has filled, by token, as the public trades feed shows them. */
    trades: new Map<string, number>(),
    /** Tokens whose shares haven't settled on chain yet: the fill shows on the feed, not in the wallet. */
    settling: new Set<string>(),
    /** Token ids whose order never reaches the market (the request times out before it's matched). */
    dropped: new Set<string>(),
    /** The trades feed can't be read right now. */
    feedDown: false,
    bridge: new Map<string, { status: string; fromAmountBaseUnit?: string }[]>(),
    keeperUsdc: 0n,
    chain: new Map<number, { status: Record<string, object>; payoutUsdc: bigint }>(),
    distributions: [] as { roundId: number; payout: bigint; deposit: bigint }[],
  };
  let counter = 0;
  const io = {
    solUsd: async () => 100,
    fetchPrices: async (ids: string[]) => new Map(ids.map((id) => [id, [world.prices.get(id) ?? 0.5, 1 - (world.prices.get(id) ?? 0.5)]])),
    collateralBalance: async () => world.collateral,
    positionBalance: async (tokenId: string) => (world.settling.has(tokenId) ? 0n : world.shares.get(tokenId) ?? 0n),
    ownFills: async (_conditionId: string, tokenId: string) => (world.feedDown ? null : world.trades.get(tokenId) ?? 0),
    // Every line trades at 50 cents, so each dollar buys two shares.
    placeOutcomeBuy: async (request: { tokenId: string; usdcAmount: number; limitPrice: number }) => {
      if (world.failingTokens.has(request.tokenId)) throw new OrderKilledError("no liquidity to fill");
      if (world.dropped.has(request.tokenId)) throw new Error("timed out before the market saw the order");
      world.limits.push(request.limitPrice);
      const units = BigInt(Math.round(request.usdcAmount * 1e6));
      assert.ok(units <= world.collateral, "an order spent collateral the wallet doesn't have");
      world.collateral -= units;
      world.shares.set(request.tokenId, (world.shares.get(request.tokenId) ?? 0n) + units * 2n);
      world.trades.set(request.tokenId, (world.trades.get(request.tokenId) ?? 0) + 1);
      world.orders.push({ tokenId: request.tokenId, units });
      if (world.lostReplies.has(request.tokenId)) throw new Error("socket hang up after the market matched");
      return { orderId: `order-${(counter += 1)}` };
    },
    redeemWinningShares: async (proposal: { tokenId: string }) => {
      world.collateral += world.shares.get(proposal.tokenId) ?? 0n;
      world.shares.set(proposal.tokenId, 0n);
      return `0xredeem${(counter += 1)}`;
    },
    createWithdrawAddresses: async () => ({ evm: `0xbridge${(counter += 1)}`, svm: "" }),
    signCollateralTransfer: async (to: string, amount: bigint) => {
      const hash = `0x${(counter += 1).toString(16).padStart(64, "0")}` as `0x${string}`;
      world.signed.set(hash, { to, amount });
      return { hash, raw: hash };
    },
    sendSigned: async (_raw: `0x${string}`, hash: `0x${string}`) => {
      const next = world.sendQueue.shift();
      if (next === "stale") return "stale" as const;
      if (next === "revert") throw new TransferReverted("polygon transaction reverted");
      const transfer = world.signed.get(hash);
      assert.ok(transfer);
      if (!world.mined.has(hash)) {
        world.mined.add(hash);
        world.collateral -= transfer.amount;
        world.bridge.set(transfer.to, [...(world.bridge.get(transfer.to) ?? []), { status: "PROCESSING", fromAmountBaseUnit: transfer.amount.toString() }]);
      }
      if (next === "throw") throw new Error("connection reset after broadcast");
      return "mined" as const;
    },
    bridgeStatus: async (address: string) => world.bridge.get(address) ?? [],
    keeperWallet: () => "Keeper1111111111111111111111111111111111111",
    keeperUsdcBalance: async () => world.keeperUsdc,
    ensureKeeperUsdcAccount: async () => undefined,
    fetchOnChainRound: async (roundId: number) => {
      const round = world.chain.get(roundId) ?? { status: { executed: {} }, payoutUsdc: 0n };
      return { status: round.status, payoutUsdc: new BN(round.payoutUsdc.toString()) } as never;
    },
    distributeOnChain: async (roundId: number, payout: bigint, _root: Uint8Array, deposit = 0n) => {
      assert.ok(deposit <= world.keeperUsdc, "deposited more than the keeper holds");
      world.keeperUsdc -= deposit;
      world.chain.set(roundId, { status: payout > 0n ? { settledWin: {} } : { settledLoss: {} }, payoutUsdc: payout });
      world.distributions.push({ roundId, payout, deposit });
      return `sig-${roundId}`;
    },
    depositCreatorSurplus: async () => null,
  };
  /** The bridge finishes every withdrawal in flight and the USDC lands with the keeper. */
  const land = () => {
    for (const [address, transfers] of world.bridge) {
      if (transfers.every((transfer) => transfer.status === "COMPLETED")) continue;
      world.bridge.set(address, transfers.map((transfer) => ({ ...transfer, status: "COMPLETED" })));
      const sent = [...world.signed.entries()].find(([hash, transfer]) => transfer.to === address && world.mined.has(hash));
      if (sent) world.keeperUsdc += sent[1].amount;
    }
  };
  return { world, io, land };
}

describe("live follow-up", { skip, concurrency: false }, () => {
  let prisma: typeof import("../src/db").prisma;
  let live: typeof import("../src/live");

  before(async () => {
    ({ prisma } = await import("../src/db"));
    live = await import("../src/live");
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE "Round", "Voter" RESTART IDENTITY CASCADE');
  });

  /** An executed live round with one bet per line, waiting for its stake on Polygon. */
  async function liveRound(id: number, stakeUsdc: bigint, lines: { share: number; startsIn: number }[]) {
    const now = Date.now();
    await prisma.round.create({
      data: {
        id,
        status: "executed",
        startTs: new Date(now - 86_400_000),
        endTs: new Date(now - 3_600_000),
        treasuryLamports: "0",
        dailyFeeLamports: "0",
        stakeUsdc: stakeUsdc.toString(),
        holders: { create: HOLDERS.map((wallet, index) => ({ wallet, amount: String([700, 300][index]) })) },
        proposals: {
          create: lines.map((line, index) => ({
            index,
            game: index,
            sport: "nba",
            league: "nba",
            leagueName: "NBA",
            eventSlug: `game-${id}-${index}`,
            title: `Game ${index}`,
            conditionId: `${id}${index}`.padStart(64, "0"),
            outcomeIndex: 0,
            tokenId: `${id}0${index}`,
            team: `Team ${index}`,
            teamAbbr: `T${index}`,
            opponent: "Them",
            gameStart: new Date(now + line.startsIn),
            price: 0.5,
            polymarketUrl: "https://polymarket.com",
          })),
        },
        bets: {
          create: lines.map((line, index) => ({
            proposalIndex: index,
            crowd: 50,
            stakeShare: line.share,
            stakeLamports: "0",
            stakeUsdc: ((stakeUsdc * BigInt(Math.round(line.share * 1e6))) / 1_000_000n).toString(),
            entryPrice: 0.5,
          })),
        },
        execution: { create: { mode: "live" } },
      },
    });
  }

  const execution = (roundId: number) => prisma.execution.findUniqueOrThrow({ where: { roundId } });
  const grade = (roundId: number, status: "won" | "lost") =>
    prisma.bet.updateMany({ where: { roundId, status: "pending" }, data: { status } });

  it("keeps overlapping rounds' money apart in the shared wallet", async () => {
    const { world, io, land } = fakeWorld();
    live.useLiveIo(io);

    // Round 1: two lines. The second's game started before it could be bought (the keeper was down), so it sits out.
    await liveRound(1, 100n * USDC, [
      { share: 0.6, startsIn: SOON },
      { share: 0.4, startsIn: -60_000 },
    ]);
    await live.liveFollowUp();
    assert.equal((await execution(1)).stage, "funding", "nothing is ordered before the stake lands");

    world.collateral = 98n * USDC; // the bridge's rate came in a little under the estimate
    await live.liveFollowUp();
    let one = await execution(1);
    assert.equal(one.stage, "ordered");
    assert.equal(one.budgetUsdc, String(98n * USDC));
    assert.deepEqual(world.orders, [{ tokenId: "100", units: 58_800_000n }]);
    assert.equal(one.heldUsdc, String(39_200_000n), "the skipped line's stake stays set aside for round 1");
    const missed = await prisma.bet.findFirstOrThrow({ where: { roundId: 1, proposalIndex: 1 } });
    assert.deepEqual([missed.status, missed.orderId], ["skipped", "missed"]);
    assert.deepEqual(world.limits, [0.52], "bought with a two-cent slippage cap");

    // Round 2 lands while round 1 is still holding its leftover. It only spends its own stake.
    await liveRound(2, 50n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral += 50n * USDC;
    await live.liveFollowUp();
    assert.equal((await execution(2)).stage, "ordered");
    assert.equal((await execution(2)).budgetUsdc, String(50n * USDC));
    assert.equal(world.collateral, 39_200_000n, "round 1's leftover is untouched");

    // Both win at once. Round 1 sends holders 90% of its $117.60 of winnings; its 10%, plus the
    // skipped line's $39.20, stays on Polygon for a later day. Round 2 waits its turn.
    await grade(1, "won");
    await grade(2, "won");
    await live.liveFollowUp();
    one = await execution(1);
    assert.equal(one.stage, "withdrawing");
    assert.equal(one.withdrawUsdc, String(105_840_000n));
    assert.equal((await prisma.round.findUniqueOrThrow({ where: { id: 1 } })).carryOutUsdc, String(11_760_000n + 39_200_000n));
    assert.equal((await execution(2)).stage, "ordered", "only one withdrawal is in flight at a time");
    assert.equal(world.collateral, 50_960_000n, "the treasury's share stays as collateral");
    assert.equal(world.shares.get("200"), 100n * USDC, "round 2 hasn't redeemed yet");

    // The bridge is still working: nothing is distributed yet.
    await live.liveFollowUp();
    assert.equal(world.distributions.length, 0);

    land();
    await live.liveFollowUp();
    assert.deepEqual(world.distributions[0], { roundId: 1, payout: 105_840_000n, deposit: 105_840_000n });
    assert.equal((await execution(1)).stage, "distributed");
    assert.equal((await prisma.round.findUniqueOrThrow({ where: { id: 1 } })).payoutUsdc, "105840000");
    // With round 1 done, round 2 redeemed its $100 and sent holders $90 in the same pass.
    assert.equal((await execution(2)).stage, "withdrawing");
    assert.equal(world.collateral, 50_960_000n + 10n * USDC);

    land();
    await live.liveFollowUp();
    assert.deepEqual(world.distributions[1], { roundId: 2, payout: 90n * USDC, deposit: 90n * USDC });
    assert.equal(world.keeperUsdc, 0n);
  });

  it("records a losing day with nothing to withdraw", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(3, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    await live.liveFollowUp();
    await grade(3, "lost");
    await live.liveFollowUp();
    assert.equal((await execution(3)).stage, "distributed");
    assert.deepEqual(world.distributions, [{ roundId: 3, payout: 0n, deposit: 0n }]);
    assert.equal(world.signed.size, 0);
  });

  it("recovers from crashes without paying twice", async () => {
    const { world, io, land } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(4, 20n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 20n * USDC;

    // A crash after the order went out but before its id was saved: the shares are there, so it isn't re-bought.
    await prisma.execution.update({ where: { roundId: 4 }, data: { budgetUsdc: String(20n * USDC), heldUsdc: String(20n * USDC) } });
    await prisma.bet.updateMany({ where: { roundId: 4 }, data: { orderId: "placing" } });
    world.collateral = 0n;
    world.shares.set("400", 40n * USDC);
    await live.liveFollowUp();
    assert.equal(world.orders.length, 0);
    assert.equal((await prisma.bet.findFirstOrThrow({ where: { roundId: 4 } })).orderId, "recovered");
    assert.equal((await execution(4)).stage, "ordered");

    // A crash after broadcasting the withdrawal: the retry resends the same signed transfer.
    await grade(4, "won");
    world.sendQueue.push("throw");
    await live.liveFollowUp();
    assert.equal((await execution(4)).stage, "ordered");
    assert.equal(world.signed.size, 1);
    await live.liveFollowUp();
    assert.equal(world.signed.size, 1, "no second transfer was signed");
    assert.equal((await execution(4)).stage, "withdrawing");
    assert.equal(world.collateral, 4n * USDC, "only the holders' $36 left; the treasury's $4 stays");

    // A crash after distributing but before saving it: the chain's record is taken as is.
    land();
    world.chain.set(4, { status: { settledWin: {} }, payoutUsdc: 36n * USDC });
    await live.liveFollowUp();
    assert.equal(world.distributions.length, 0);
    assert.equal((await execution(4)).stage, "distributed");
    assert.equal((await prisma.round.findUniqueOrThrow({ where: { id: 4 } })).payoutUsdc, String(36n * USDC));
  });

  it("re-signs a withdrawal whose nonce went elsewhere", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(5, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    await live.liveFollowUp();
    await grade(5, "won");
    world.sendQueue.push("stale");
    await live.liveFollowUp();
    const stale = await execution(5);
    assert.equal(stale.stage, "ordered");
    assert.equal(stale.withdrawRaw, null);
    await live.liveFollowUp();
    assert.equal(world.signed.size, 2);
    assert.equal(world.mined.size, 1, "only the fresh transfer was sent");
    assert.equal((await execution(5)).stage, "withdrawing");
  });

  it("buys each line just before its game, and sits out one the market turned on", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(7, 30n * USDC, [
      { share: 0.5, startsIn: SOON },
      { share: 0.5, startsIn: 5 * 3_600_000 },
    ]);
    world.collateral = 30n * USDC;
    await live.liveFollowUp();
    let seven = await execution(7);
    assert.equal(seven.stage, "funding", "the late game's line is still waiting");
    assert.deepEqual(world.orders.map((order) => order.tokenId), ["700"]);
    assert.equal(seven.heldUsdc, String(15n * USDC), "the waiting line's half stays reserved");

    // Tomorrow's stake lands meanwhile. It can't touch the half still reserved for round 7.
    await liveRound(8, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral += 10n * USDC;
    await live.liveFollowUp();
    assert.equal((await execution(8)).budgetUsdc, String(10n * USDC));
    assert.equal(world.collateral, 15n * USDC);

    // Before the late game, its pick's star is ruled out: 50¢ to 38¢.
    world.prices.set("71".padStart(64, "0"), 0.38);
    await prisma.proposal.updateMany({ where: { roundId: 7, index: 1 }, data: { gameStart: new Date(Date.now() + SOON) } });
    await live.liveFollowUp();
    seven = await execution(7);
    assert.equal(seven.stage, "ordered");
    const moved = await prisma.bet.findFirstOrThrow({ where: { roundId: 7, proposalIndex: 1 } });
    assert.deepEqual([moved.status, moved.orderId, moved.payoutUsdc], ["skipped", "moved", String(15n * USDC)]);
    assert.equal(seven.heldUsdc, String(15n * USDC), "its stake rides back with the withdrawal");
    assert.equal(world.orders.length, 2, "nothing was bought for the moved line");
  });

  it("does not buy a line twice when the reply to a filled order is lost", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(11, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    // The market matches the order, but the reply never arrives.
    world.lostReplies.add("1100");
    await live.liveFollowUp();
    assert.equal(world.orders.length, 1);
    assert.equal((await prisma.bet.findFirstOrThrow({ where: { roundId: 11 } })).orderId, "placing", "the line stays marked until its shares are checked");
    // The next tick finds the shares and records the fill instead of buying again.
    world.lostReplies.clear();
    await live.liveFollowUp();
    assert.equal(world.orders.length, 1, "no second buy");
    assert.equal((await prisma.bet.findFirstOrThrow({ where: { roundId: 11 } })).orderId, "recovered");
    assert.equal((await execution(11)).stage, "ordered");
  });

  it("does not buy a line twice while its fill is still settling on chain", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(12, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    world.settling.add("1200");
    world.lostReplies.add("1200");
    await live.liveFollowUp();
    assert.equal(world.orders.length, 1);
    // The shares aren't in the wallet yet, but the trades feed already shows the match.
    world.lostReplies.clear();
    await live.liveFollowUp();
    assert.equal(world.orders.length, 1, "no second buy while the feed shows the fill");
    assert.equal((await prisma.bet.findFirstOrThrow({ where: { roundId: 12 } })).orderId, "recovered");
  });

  it("waits, without buying, while the feed can't be read", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(14, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    world.settling.add("1400");
    world.lostReplies.add("1400");
    await live.liveFollowUp();
    world.lostReplies.clear();
    world.feedDown = true;
    await live.liveFollowUp();
    assert.equal(world.orders.length, 1, "an unreadable feed is not a reason to buy again");
    assert.equal((await prisma.bet.findFirstOrThrow({ where: { roundId: 14 } })).orderId, "placing");
    world.feedDown = false;
    await live.liveFollowUp();
    assert.equal((await prisma.bet.findFirstOrThrow({ where: { roundId: 14 } })).orderId, "recovered");
    assert.equal(world.orders.length, 1);
  });

  it("sends a line again only after the feed has had time to show nothing", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(13, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    world.dropped.add("1300");
    await live.liveFollowUp();
    assert.equal(world.orders.length, 0);
    await live.liveFollowUp();
    assert.equal(world.orders.length, 0, "still inside the recheck window");
    await prisma.bet.updateMany({ where: { roundId: 13 }, data: { placedAt: new Date(Date.now() - 10 * 60_000) } });
    world.dropped.clear();
    await live.liveFollowUp();
    assert.equal(world.orders.length, 1, "the order that never matched is sent again");
  });

  it("sits out a line whose game was inside the buffer when the picks closed, and returns its stake", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    // The picks closed now, and the game kicks off five minutes later: inside the 15-minute buffer.
    await liveRound(17, 10n * USDC, [{ share: 1, startsIn: 5 * 60_000 }]);
    await prisma.round.update({ where: { id: 17 }, data: { endTs: new Date(Date.now()) } });
    world.collateral = 10n * USDC;
    await live.liveFollowUp();
    const bet = await prisma.bet.findFirstOrThrow({ where: { roundId: 17 } });
    assert.equal(world.orders.length, 0, "nothing is bought");
    assert.deepEqual([bet.status, bet.orderId, bet.payoutUsdc], ["skipped", "too_close", (10n * USDC).toString()]);
  });

  it("keeps carry a funding round has claimed out of later rounds' budgets", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    // Round 60 claimed $5 of carry, and its bridge hasn't delivered yet. Only that carry is in the wallet.
    await liveRound(60, 10n * USDC, []);
    await prisma.round.update({ where: { id: 60 }, data: { carryInUsdc: (5n * USDC).toString() } });
    await liveRound(61, 4n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 5n * USDC;
    await live.liveFollowUp();
    assert.equal((await execution(61)).budgetUsdc, null, "round 61 may not spend round 60's carry");
    assert.equal((await execution(60)).budgetUsdc, null);
    assert.match((await execution(60)).detail ?? "", /waiting for the bridge/);
  });

  it("records a partly funded day's stakes at what the wallet actually set aside", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(15, 10n * USDC, [
      { share: 0.5, startsIn: SOON },
      { share: 0.5, startsIn: SOON },
    ]);
    // Only $6 of the $10 bridge landed.
    world.collateral = 6n * USDC;
    await live.liveFollowUp();
    const bets = await prisma.bet.findMany({ where: { roundId: 15 }, orderBy: { proposalIndex: "asc" } });
    assert.deepEqual(bets.map((bet) => bet.stakeUsdc), ["3000000", "3000000"]);
  });

  it("never spends winnings another round is still withdrawing", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(21, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    await live.liveFollowUp();
    await grade(21, "won");
    // Round 22's bridged stake lands before the tick. Round 21 redeems $20 of winnings, sends its $18 share,
    // and keeps $2 for carry. Only the $100 that's left after that is free for round 22.
    world.collateral += 100n * USDC;
    await liveRound(22, 110n * USDC, [{ share: 1, startsIn: 5 * 3_600_000 }]);
    await live.liveFollowUp();
    assert.equal((await execution(21)).stage, "withdrawing");
    assert.equal((await execution(22)).budgetUsdc, String(100n * USDC));
  });

  it("holds a second withdrawal while an earlier signed transfer is still unconfirmed", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(41, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    await live.liveFollowUp();
    await grade(41, "won");
    // The broadcast goes out, but the receipt wait fails on every retry: round 41 stays signed and unconfirmed.
    world.sendQueue.push("throw", "throw", "throw");
    await live.liveFollowUp();
    assert.equal((await execution(41)).stage, "ordered");
    const signedBefore = world.signed.size;

    world.collateral += 100n * USDC;
    await liveRound(42, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    await live.liveFollowUp();
    await grade(42, "won");
    await live.liveFollowUp();
    assert.equal(world.signed.size, signedBefore, "round 42 waited for round 41's transfer instead of signing its own");
    assert.equal((await execution(42)).withdrawRaw, null);
  });

  it("signs a reverted withdrawal again with a fresh nonce", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(31, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    await live.liveFollowUp();
    await grade(31, "won");
    world.sendQueue.push("revert");
    await live.liveFollowUp();
    const reverted = await execution(31);
    assert.deepEqual([reverted.stage, reverted.withdrawRaw], ["ordered", null]);
    await live.liveFollowUp();
    assert.equal((await execution(31)).stage, "withdrawing");
    assert.equal(world.mined.size, 1, "only the fresh transfer moved money");
    assert.equal(world.signed.size, 2);
  });

  it("keeps retrying an order until its game starts", async () => {
    const { world, io } = fakeWorld();
    live.useLiveIo(io);
    await liveRound(6, 10n * USDC, [{ share: 1, startsIn: SOON }]);
    world.collateral = 10n * USDC;
    world.failingTokens.add("600");
    await live.liveFollowUp();
    const stuck = await execution(6);
    assert.equal(stuck.stage, "funding");
    assert.match(stuck.detail ?? "", /no liquidity/);
    assert.equal((await prisma.bet.findFirstOrThrow({ where: { roundId: 6 } })).orderId, null);
    world.failingTokens.clear();
    await live.liveFollowUp();
    assert.equal((await execution(6)).stage, "ordered");
    assert.equal(world.orders.length, 1);
  });
});
