import type { Proposal, Round, Sport } from "@prisma/client";
import { BOARD_GAMES, MAX_GAMES, OPENING_GAMES, ORDER_LEAD_MINUTES, buildBook, canBeBet, categorizeSport, fillDecision, splitReturns } from "@dao-bet/shared";
import { prisma } from "../db";
import { config } from "../config";
import { fetchCandidateGames, fetchPrices, fetchResults, isOpenPrice, sideResult, type CandidateGame } from "../polymarket/gamma";
import { lamportsToUsdc, solUsd } from "../prices";
import { PLACING, executeLiveBook, liveFollowUp, syncLiveRound } from "../live";
import { invalidateScoreboard } from "../api";
import { isPlaceholderLogo, teamLogo } from "../logos";
import { claimCarry } from "../carry";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** The opening board takes no more than this many games from one category. */
const MAX_PER_CATEGORY = 4;
/** After the opening, at most this many games join the board an hour, so the board grows through the day. */
const JOIN_PER_HOUR = 2;
/** No games are added this close to the lock, so there's time to pick them. */
const LAST_ADD_BEFORE_LOCK = HOUR;

let ticking = false;

export async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    await step("close", closeDueRound);
    await step("slate", maintainOpenRound);
    if (config.executionMode === "paper") await step("fills", fillPaperBets);
    await step("results", resolveResults);
    await step("logos", refreshLogos);
    if (config.executionMode === "live") await step("live", liveFollowUp);
  } finally {
    ticking = false;
  }
}

async function step(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.warn(`tick step "${name}" failed`, error);
  }
}

/**
 * Swap placeholder logos on games still ahead for real ones. Covers slates
 * built before the logo source existed or while it was unreachable.
 */
async function refreshLogos(): Promise<void> {
  const stale = await prisma.proposal.findMany({
    where: { gameStart: { gt: new Date(Date.now() - DAY) }, OR: [{ teamLogo: null }, { teamLogo: { contains: "polymarket-upload" } }] },
  });
  for (const proposal of stale) {
    const found = await teamLogo(proposal.league, proposal);
    if (found.teamLogo === proposal.teamLogo || isPlaceholderLogo(found.teamLogo)) continue;
    await prisma.proposal.update({ where: { id: proposal.id }, data: found });
  }
}

/** The next daily close at least an hour away, so a fresh form is never seconds from locking. */
export function nextClose(after: Date): Date {
  const close = new Date(
    Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), after.getUTCDate(), config.closeHourUtc),
  );
  while (close.getTime() <= after.getTime() + HOUR) close.setTime(close.getTime() + DAY);
  return close;
}

/**
 * A round's slate is every game that starts in the 24 hours after its form
 * closes. Each game belongs to exactly one round, and nothing on the slate has
 * started by the time the bets go in.
 */
function slateWindow(round: Pick<Round, "endTs">): [Date, Date] {
  return [round.endTs, new Date(round.endTs.getTime() + DAY)];
}

async function maintainOpenRound(): Promise<void> {
  let round = await prisma.round.findFirst({
    where: { status: "open" },
    orderBy: { id: "desc" },
    include: { proposals: true },
  });
  if (!round) {
    const latest = await prisma.round.findFirst({ orderBy: { id: "desc" } });
    const now = new Date();
    // After a close, the next form picks up exactly where the last one ended.
    const endTs =
      latest && latest.endTs.getTime() + DAY > now.getTime() + HOUR
        ? new Date(latest.endTs.getTime() + DAY)
        : nextClose(now);
    round = await prisma.round.create({
      data: {
        id: (latest?.id ?? 0) + 1,
        status: "open",
        startTs: now,
        endTs,
        treasuryLamports: config.paperTreasuryLamports,
        dailyFeeLamports: config.paperDailyFeeLamports,
      },
      include: { proposals: true },
    });
    console.log(`opened round ${round.id}, closes ${round.endTs.toISOString()}`);
  }

  const [from, to] = slateWindow(round);
  const candidates = await fetchCandidateGames(from, to);
  // Odds only move while picks are open. After the lock they're the price the bet is judged against.
  if (Date.now() < round.endTs.getTime()) await refreshPrices(round.proposals, candidates);
  await recategorize(round.proposals);
  // Live rounds are bound by the on-chain program's eight games; paper rounds use the board's ceiling.
  const cap = config.executionMode === "live" ? MAX_GAMES : Infinity;
  const room = additionRoom(round.proposals, round.startTs.getTime(), round.endTs.getTime(), Date.now(), cap);
  const added = pickAdditions(round.proposals, candidates, round.endTs.getTime(), room);
  if (added.length > 0) {
    await appendGames(round.id, round.proposals, added);
    console.log(`round ${round.id}: added ${added.map((game) => game.title).join(", ")}`);
  }
  if (config.executionMode === "live") await syncLiveRound(round.id);
}

/** Games already on an open day take the category their league now has, so the board's chips stay right. */
async function recategorize(proposals: Proposal[]): Promise<void> {
  const stale = proposals.filter((proposal) => categorizeSport(proposal.league) !== proposal.sport);
  if (stale.length === 0) return;
  await Promise.all(stale.map((proposal) => prisma.proposal.update({ where: { id: proposal.id }, data: { sport: categorizeSport(proposal.league) as Sport } })));
}

async function refreshPrices(proposals: Proposal[], candidates: CandidateGame[]): Promise<void> {
  await Promise.all(
    proposals.flatMap((proposal) => {
      const data = proposalUpdate(proposal, candidates);
      return data ? [prisma.proposal.update({ where: { id: proposal.id }, data })] : [];
    }),
  );
  // A side that moved outside the candidate band stops being a candidate, so its price is read directly. Otherwise
  // its lock price, and every score and preview built on it, would freeze at the last price inside the band.
  const stranded = proposals.filter(
    (proposal) => !candidates.some((game) => game.sides.some((side) => side.conditionId === proposal.conditionId && side.outcomeIndex === proposal.outcomeIndex)),
  );
  if (stranded.length === 0) return;
  const quotes = await fetchPrices(stranded.map((proposal) => proposal.conditionId)).catch(() => new Map<string, number[]>());
  await Promise.all(
    stranded.flatMap((proposal) => {
      const price = quotes.get(proposal.conditionId)?.[proposal.outcomeIndex];
      // Only a price the slate would take: a quote outside the band is never a lock price.
      if (price === undefined || !isOpenPrice(price) || price === proposal.price) return [];
      return [prisma.proposal.update({ where: { id: proposal.id }, data: { price } })];
    }),
  );
}

/** Re-read the prices of games that haven't kicked off, so the lock price is the one at the lock, not an earlier quote. */
async function refreshLockPrices(proposals: Proposal[]): Promise<void> {
  const ahead = proposals.filter((proposal) => proposal.gameStart.getTime() > Date.now());
  if (ahead.length === 0) return;
  const quotes = await fetchPrices(ahead.map((proposal) => proposal.conditionId)).catch(() => null);
  if (!quotes) return;
  await Promise.all(
    ahead.flatMap((proposal) => {
      const price = quotes.get(proposal.conditionId)?.[proposal.outcomeIndex];
      if (price === undefined || !isOpenPrice(price) || price === proposal.price) return [];
      return [prisma.proposal.update({ where: { id: proposal.id }, data: { price } })];
    }),
  );
}

/**
 * What changed on Polymarket for one proposal since it joined the slate: its
 * price, its volume, or its kickoff (a postponement moves it). Null when nothing did.
 */
export function proposalUpdate(proposal: Pick<Proposal, "conditionId" | "outcomeIndex" | "eventSlug" | "price" | "volume" | "gameStart">, candidates: CandidateGame[]) {
  const side = candidates.flatMap((game) => game.sides.map((entry) => ({ entry, game }))).find(
    ({ entry }) => entry.conditionId === proposal.conditionId && entry.outcomeIndex === proposal.outcomeIndex,
  );
  const data: { price?: number; volume?: number; gameStart?: Date } = {};
  if (side && (side.entry.price !== proposal.price || side.game.volume !== proposal.volume)) {
    data.price = side.entry.price;
    data.volume = side.game.volume;
  }
  const kickoff = candidates.find((game) => game.eventSlug === proposal.eventSlug)?.gameStart;
  if (kickoff && kickoff.getTime() !== proposal.gameStart.getTime()) data.gameStart = kickoff;
  return Object.keys(data).length > 0 ? data : null;
}

/**
 * New games for the slate: the busiest few per sport first, then the busiest
 * of the rest, by dollars traded in the last 24 hours. A game whose market is
 * too thin or too wide to take the bet never makes it.
 */
/**
 * How many games may join the board right now. The board may hold OPENING_GAMES from the open, plus JOIN_PER_HOUR
 * for each hour since, up to the ceiling (BOARD_GAMES on paper, `cap` live). Every game already on the round counts,
 * including ones that can no longer be bet, because the round's book still holds them. Nothing joins in the last
 * hour before the lock.
 */
export function additionRoom(existing: Proposal[], startMs: number, lockMs: number, nowMs: number, cap: number): number {
  if (nowMs >= lockMs - LAST_ADD_BEFORE_LOCK) return 0;
  const hours = Math.max(0, (nowMs - startMs) / HOUR);
  const allowed = Math.min(Math.min(cap, BOARD_GAMES), OPENING_GAMES + Math.floor(JOIN_PER_HOUR * hours));
  const onBoard = new Set(existing.map((proposal) => proposal.eventSlug)).size;
  return Math.max(0, allowed - onBoard);
}

/**
 * Games from `candidates` that join the board, up to `room`. The busiest come first. A day that's still empty is
 * opening, so no more than MAX_PER_CATEGORY come from one category.
 */
export function pickAdditions(existing: Proposal[], candidates: CandidateGame[], lock: number, room = Infinity): CandidateGame[] {
  const taken = new Set(existing.map((proposal) => proposal.eventSlug));
  const opening = taken.size === 0;
  const counts = new Map<string, number>();
  let left = room;
  const pool = candidates
    .filter((game) => !taken.has(game.eventSlug) && isBettable(game) && canBeBet(game.gameStart.getTime(), lock))
    .sort((a, b) => b.volume - a.volume);
  const picked: CandidateGame[] = [];
  const take = (game: CandidateGame) => {
    picked.push(game);
    taken.add(game.eventSlug);
    counts.set(game.sport, (counts.get(game.sport) ?? 0) + 1);
    left -= 1;
  };
  for (const game of pool) {
    if (left <= 0) break;
    if (taken.has(game.eventSlug) || (opening && (counts.get(game.sport) ?? 0) >= MAX_PER_CATEGORY)) continue;
    take(game);
  }
  return picked;
}

/** Deep enough to fill the bet, tight enough to fill it fairly, and busy enough that the price means something. */
export function isBettable(game: Pick<CandidateGame, "liquidity" | "spread" | "volume">): boolean {
  return game.liquidity >= config.minLiquidityUsd && game.spread <= config.maxSpread && game.volume >= config.minVolumeUsd;
}

/** Slates only grow. Indexes never move, so a saved ballot always means the same sides. */
async function appendGames(roundId: number, existing: Proposal[], games: CandidateGame[]): Promise<void> {
  let nextIndex = existing.reduce((max, proposal) => Math.max(max, proposal.index + 1), 0);
  let nextGame = existing.reduce((max, proposal) => Math.max(max, proposal.game + 1), 0);
  const rows = games.flatMap((game) => {
    const gameIndex = nextGame;
    nextGame += 1;
    return game.sides.map((side, sideIndex) => {
      const index = nextIndex;
      nextIndex += 1;
      return {
        roundId,
        index,
        game: gameIndex,
        sport: game.sport as Sport,
        league: game.league,
        leagueName: game.leagueName,
        eventSlug: game.eventSlug,
        title: game.title,
        conditionId: side.conditionId,
        outcomeIndex: side.outcomeIndex,
        tokenId: side.tokenId,
        negRisk: side.negRisk,
        team: side.team,
        teamAbbr: side.teamAbbr,
        teamLogo: side.teamLogo,
        teamColor: side.teamColor,
        teamRecord: side.teamRecord,
        opponent: game.sides[1 - sideIndex].team,
        gameStart: game.gameStart,
        price: side.price,
        openPrice: side.price,
        volume: game.volume,
        polymarketUrl: `https://polymarket.com/event/${game.eventSlug}`,
      };
    });
  });
  await prisma.proposal.createMany({ data: rows, skipDuplicates: true });
}

async function closeDueRound(): Promise<void> {
  const round = await prisma.round.findFirst({
    where: { status: "open", endTs: { lte: new Date() } },
    orderBy: { id: "asc" },
    include: { proposals: { orderBy: { index: "asc" } } },
  });
  if (!round) return;

  if (config.executionMode === "live") {
    await executeLiveBook(round);
    return;
  }

  // Scores are judged at the lock price, so read it at the lock. A games-still-ahead price is refreshed; one already
  // under way keeps its pre-kickoff price.
  await refreshLockPrices(round.proposals);
  const usd = await solUsd();
  const placed = await prisma.$transaction(async (tx) => {
    // Same lock the ballot endpoint takes, so a ballot can't land between reading the crowd and writing the book.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BigInt(round.id)})`;
    const fresh = await tx.round.findUnique({ where: { id: round.id }, include: { proposals: { orderBy: { index: "asc" } } } });
    if (!fresh || fresh.status !== "open") return null;

    // If the keeper was down at the close, games may already be under way. Their prices are stale, so leave them out.
    const now = Date.now();
    const book = buildBook(fresh.proposals.filter((proposal) => proposal.gameStart.getTime() > now && canBeBet(proposal.gameStart.getTime(), round.endTs.getTime())));
    if (book.length === 0) {
      await tx.round.update({ where: { id: round.id }, data: { status: "cancelled" } });
      return 0;
    }

    const stake = BigInt(fresh.dailyFeeLamports);
    const weights = book.map((line) => line.crowd);
    const lamports = splitStake(stake, weights);
    // Earlier days' treasury share rides on today's bet, on top of today's fees.
    const carry = await claimCarry(tx, round.id, "paper");
    const total = lamportsToUsdc(stake, usd) + carry;
    // Split the dollar value the same way so the lines always add up to the round's stake.
    const usdc = splitStake(total, weights);
    const byIndex = new Map(fresh.proposals.map((proposal) => [proposal.index, proposal]));
    await tx.bet.createMany({
      data: book.map((line, slot) => ({
        roundId: round.id,
        proposalIndex: line.index,
        crowd: line.crowd,
        stakeShare: line.stakeShare,
        stakeLamports: lamports[slot].toString(),
        stakeUsdc: usdc[slot].toString(),
        entryPrice: byIndex.get(line.index)?.price ?? 0.5,
      })),
    });
    await tx.execution.create({
      data: { roundId: round.id, mode: "paper", detail: `paper book at ${usd.toFixed(2)} USD/SOL` },
    });
    await tx.round.update({
      where: { id: round.id },
      data: {
        status: "executed",
        solUsd: usd,
        stakeLamports: stake.toString(),
        stakeUsdc: total.toString(),
        carryInUsdc: carry.toString(),
      },
    });
    return book.length;
  });
  if (placed === 0) console.log(`round ${round.id} closed with nothing over the floor`);
  else if (placed) console.log(`round ${round.id} placed ${placed} paper bets`);
}

/** Integer split in proportion to `weights`; rounding dust goes to the first (strongest) line. */
export function splitStake(stake: bigint, weights: number[]): bigint[] {
  const scaled = weights.map((weight) => BigInt(Math.round(weight * 10_000)));
  const total = scaled.reduce((sum, weight) => sum + weight, 0n);
  if (total === 0n) return weights.map(() => 0n);
  const shares = scaled.map((weight) => (stake * weight) / total);
  shares[0] += stake - shares.reduce((sum, share) => sum + share, 0n);
  return shares;
}

/**
 * Grade every side of every closed slate from Polymarket's own resolution, so
 * the book settles on real results and every pick on the leaderboard counts.
 */
/**
 * Paper mode's stand-in for the live keeper's orders. Each line is bought
 * shortly before its own game at the price then, so news after the lock is
 * priced in; a line the market turned on since the lock sits out and its
 * stake comes back. Live mode applies the same rule in `live.ts`.
 */
async function fillPaperBets(): Promise<void> {
  const now = Date.now();
  const open = await prisma.bet.findMany({
    where: { status: "pending", orderId: null, round: { execution: { mode: "paper" } } },
    include: { round: { include: { proposals: true } } },
  });
  const due = open.flatMap((bet) => {
    const proposal = bet.round.proposals.find((item) => item.index === bet.proposalIndex);
    return proposal && now >= proposal.gameStart.getTime() - ORDER_LEAD_MINUTES * 60_000 ? [{ bet, proposal }] : [];
  });
  if (due.length === 0) return;
  const live = due.filter(({ proposal }) => now < proposal.gameStart.getTime()).map(({ proposal }) => proposal.conditionId);
  const prices = live.length > 0 ? await fetchPrices(live).catch(() => new Map<string, number[]>()) : new Map<string, number[]>();
  for (const { bet, proposal } of due) {
    const price = prices.get(proposal.conditionId)?.[proposal.outcomeIndex] ?? null;
    const decision = fillDecision({ now, gameStart: proposal.gameStart.getTime(), lockPrice: proposal.price, price });
    if (decision.action === "wait") continue;
    if (decision.action === "buy" && price !== null) {
      await prisma.bet.update({ where: { id: bet.id }, data: { orderId: "paper", entryPrice: price } });
    } else if (decision.action === "skip") {
      await prisma.bet.update({ where: { id: bet.id }, data: { orderId: decision.reason, status: "skipped", payoutUsdc: bet.stakeUsdc } });
      console.log(`round ${bet.roundId} line ${bet.proposalIndex} sat out (${decision.reason})`);
    }
  }
}

async function resolveResults(): Promise<void> {
  const now = Date.now();
  const due = await prisma.proposal.findMany({
    where: {
      result: null,
      gameStart: { lte: new Date(now - 2 * HOUR) },
      round: { status: { not: "open" } },
    },
    take: 200,
  });
  if (due.length > 0) {
    const results = await fetchResults(due.map((proposal) => proposal.conditionId));
    const updates = due.flatMap((proposal) => {
      const found = results.get(proposal.conditionId);
      // Paper treats a game that never resolves within a week as void. Live never does: its refunds are only
      // booked from a market that really resolved, so an overdue line waits for the chain (and is logged).
      const overdue = proposal.gameStart.getTime() < now - 7 * DAY;
      if (!found && overdue && config.executionMode === "live") console.warn(`live line ${proposal.id} is a week past its game with no result yet`);
      const stale = overdue && config.executionMode === "paper";
      if (!found && !stale) return [];
      const result = found ? sideResult(found, proposal.outcomeIndex) : "void";
      return [prisma.proposal.update({ where: { id: proposal.id }, data: { result } })];
    });
    await Promise.all(updates);
    if (updates.length > 0) invalidateScoreboard();
  }

  // A line is graded only once it was actually bought. A line still being checked for a fill waits for that check.
  const pending = await prisma.bet.findMany({
    where: { status: "pending", orderId: { not: null, notIn: [PLACING] } },
    include: { round: { include: { proposals: true } } },
  });
  for (const bet of pending) {
    const proposal = bet.round.proposals.find((item) => item.index === bet.proposalIndex);
    if (!proposal?.result) continue;
    const stake = BigInt(bet.stakeUsdc);
    const payout =
      proposal.result === "won"
        ? (stake * 1_000_000n) / BigInt(Math.max(1, Math.round(bet.entryPrice * 1_000_000)))
        : proposal.result === "void"
          ? stake
          : 0n;
    await prisma.bet.update({
      where: { id: bet.id },
      data: { status: proposal.result, payoutUsdc: payout.toString() },
    });
  }

  const executed = await prisma.round.findMany({ where: { status: "executed" }, include: { bets: true, execution: true } });
  for (const round of executed) {
    if (round.bets.length === 0 || round.bets.some((bet) => bet.status === "pending")) continue;
    // Holders get 90% of winnings; the rest, and every refund, goes back to the treasury for a later day.
    // In live mode the keeper records both from what actually redeemed, so only the status changes here.
    const split = splitReturns(round.bets);
    const paper = round.execution?.mode !== "live";
    await prisma.round.update({
      where: { id: round.id },
      data: { status: "settled", ...(paper ? { payoutUsdc: split.holders.toString(), carryOutUsdc: split.treasury.toString() } : {}) },
    });
    console.log(`round ${round.id} settled: ${Number(split.holders) / 1e6} USDC to holders, ${Number(split.treasury) / 1e6} back to the treasury`);
  }
}
