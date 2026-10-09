import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { Bet, Proposal, Round } from "@prisma/client";
import { createHash } from "node:crypto";
import {
  ROOM_OPENS_AT_PICKERS,
  canBeBet,
  cleanNickname,
  nicknameFor,
  pickScore,
  type BallotView,
  type ClaimView,
  type LeaderRow,
  type MeView,
  type RoundView,
  type StatsView,
  type LineHistoryView,
  type TreasuryDay,
  type TreasuryView,
} from "@dao-bet/shared";
import { prisma } from "./db";
import { config } from "./config";
import { isPracticeVoter, isVoterId, mayReadPicks, parseCard, recountCrowd, snapshotWeight, verifyCard, verifyName } from "./cards";
import { isPubkey } from "./distribution";
import { snapshotAudit } from "./holders";
import { TOO_FAST, clientAddress, practiceKey, rateLimit, unverifiedKey, windowLimit } from "./limits";
import { roundDistribution } from "./payouts";
import { pendingCarry } from "./carry";
import { hourlyVolume, priceHistory } from "./polymarket/history";
import { claimedRounds } from "./solana/treasury";
import { lamportsToUsdc, solUsd } from "./prices";

type FullRound = Round & { proposals: Proposal[]; bets: Bet[] };

const fullRound = {
  proposals: { orderBy: { index: "asc" } },
  bets: { orderBy: { stakeShare: "desc" } },
} as const;

/** A wallet's signed writes per minute, across ballots and renames. */
const walletWrites = windowLimit({ windowMs: 60_000, max: 30 });

/** A wallet's read proof, from headers so the signature never lands in a URL, a log, or a referrer. */
function readProof(c: Context): { signedAt?: string; signature?: string; site?: string } {
  return {
    signedAt: c.req.header("x-lockroom-read-at"),
    signature: c.req.header("x-lockroom-read-signature"),
    site: c.req.header("x-lockroom-read-site"),
  };
}

export function createApp(): Hono {
  const app = new Hono();
  app.use("*", cors());
  app.post("*", bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ error: "That request is too large." }, 413) }));
  app.post("*", rateLimit({ windowMs: 60_000, max: 600, key: unverifiedKey }));
  app.post("*", rateLimit({ windowMs: 60_000, max: 30, key: practiceKey }));
  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: "Something went wrong on our side." }, 500);
  });

  app.get("/health", (c) => c.json({ ok: true, mode: config.executionMode }));

  app.get("/rounds/current", async (c) => {
    const round = await prisma.round.findFirst({
      where: { status: "open" },
      orderBy: { id: "desc" },
      include: fullRound,
    });
    return c.json(round ? await toRoundView(round) : null);
  });

  app.get("/rounds", async (c) => {
    const limit = Math.min(30, Math.max(1, Number(c.req.query("limit") ?? 14) || 14));
    const rounds = await prisma.round.findMany({
      where: { status: { not: "open" } },
      orderBy: { id: "desc" },
      take: limit,
      include: fullRound,
    });
    const counts = await voterCounts(rounds.map((round) => round.id));
    return c.json(await Promise.all(rounds.map((round) => toRoundView(round, counts.get(round.id) ?? { voters: 0, weight: 0 }))));
  });

  // Only sides on a slate can be looked up, so this never proxies arbitrary markets.
  app.get("/rounds/:id/games/:game/history", async (c) => {
    const id = Number(c.req.param("id"));
    const game = Number(c.req.param("game"));
    if (!Number.isInteger(id) || !Number.isInteger(game)) return c.json({ error: "unknown game" }, 404);
    const sides = await prisma.proposal.findMany({ where: { roundId: id, game }, orderBy: { index: "asc" } });
    if (sides.length === 0) return c.json({ error: "unknown game" }, 404);
    try {
      const [volume, histories] = await Promise.all([
        hourlyVolume([...new Set(sides.map((side) => side.conditionId))]),
        Promise.all(sides.map((side) => priceHistory(side.tokenId))),
      ]);
      const view: LineHistoryView = {
        game,
        volume,
        sides: sides.map((side, position) => ({ index: side.index, team: side.team, teamColor: side.teamColor, points: histories[position] })),
      };
      return c.json(view);
    } catch {
      return c.json({ error: "line history is unavailable right now" }, 502);
    }
  });

  app.get("/rounds/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "unknown round" }, 404);
    const round = await prisma.round.findUnique({ where: { id }, include: fullRound });
    return round ? c.json(await toRoundView(round)) : c.json({ error: "unknown round" }, 404);
  });

  app.get("/ballot", async (c) => {
    const voter = c.req.query("voter") ?? "";
    if (!isVoterId(voter)) return c.json({ error: "voter is required" }, 400);
    const round = await prisma.round.findFirst({ where: { status: "open" }, orderBy: { id: "desc" } });
    const [rows, card] = round
      ? await Promise.all([
          prisma.paperVote.findMany({ where: { roundId: round.id, voter } }),
          prisma.card.findUnique({ where: { roundId_voter: { roundId: round.id, voter } } }),
        ])
      : [[], null];
    const weight = isPracticeVoter(voter) || !round ? 1n : await walletWeight(round.id, voter);
    // Picks are private until the day locks: only the wallet that signed a read may see its open picks.
    const proof = readProof(c);
    const visible = !round || mayReadPicks(voter, proof.signedAt, proof.signature, proof.site);
    const view: BallotView = {
      voter,
      name: await voterName(voter),
      allocations: visible ? Object.fromEntries(rows.map((row) => [String(row.proposalIndex), row.percent])) : null,
      savedAt: visible ? (card?.signedAt.toISOString() ?? (rows.length > 0 ? rows[0].createdAt.toISOString() : null)) : null,
      weight: weight.toString(),
    };
    return c.json(view);
  });

  /**
   * File a card. Wallets sign `ballotMessage` and weigh their snapshot balance;
   * practice-season browsers (outside live mode) weigh 1 and need no signature.
   */
  app.post("/ballot", async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { voter?: unknown; allocations?: unknown; signedAt?: unknown; signature?: unknown; site?: unknown }
      | null;
    const voter = typeof body?.voter === "string" ? body.voter : "";
    if (!isVoterId(voter)) return c.json({ error: "voter is required" }, 400);
    if (isPracticeVoter(voter) && config.executionMode === "live") {
      return c.json({ error: "Connect a wallet to pick." }, 400);
    }
    const round = await prisma.round.findFirst({
      where: { status: "open" },
      orderBy: { id: "desc" },
      include: { proposals: true },
    });
    if (!round || round.endTs.getTime() <= Date.now()) {
      return c.json({ error: "Today's picks are closed. A new slate opens shortly." }, 409);
    }

    const lines = parseCard(body?.allocations, biddable(round));
    if (typeof lines === "string") return c.json({ error: lines }, 400);

    let weight = 1n;
    let signed: { at: Date; message: string; signature: string } | null = null;
    if (!isPracticeVoter(voter)) {
      const verified = verifyCard(voter, round.id, lines, body?.signedAt, body?.signature, body?.site);
      if (typeof verified === "string") return c.json({ error: verified }, 401);
      // Charged once the signature checks out, before the balance lookup, so a signed request from a non-holder spends it too.
      const wait = walletWrites(voter);
      if (wait !== null) {
        c.header("Retry-After", String(wait));
        return c.json({ error: TOO_FAST }, 429);
      }
      weight = await walletWeight(round.id, voter);
      if (weight === 0n) return c.json({ error: "Only wallets holding $LOCKR since today's picks opened can pick." }, 403);
      signed = verified;
    }

    const outcome = await prisma.$transaction(async (tx) => {
      // Serialize cards per round so the crowd average never reads a half-written card.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BigInt(round.id)})`;
      // The close takes the same lock; re-check under it so a late card can't slip past the book.
      const current = await tx.round.findUnique({ where: { id: round.id }, select: { status: true, endTs: true } });
      if (current?.status !== "open" || current.endTs.getTime() <= Date.now()) return "closed" as const;
      const existing = await tx.card.findUnique({ where: { roundId_voter: { roundId: round.id, voter } } });
      // A replayed older signature must never overwrite a newer card.
      if (signed && existing?.signedAt && existing.signedAt >= signed.at) return "stale" as const;
      await tx.paperVote.deleteMany({ where: { roundId: round.id, voter } });
      await tx.paperVote.createMany({
        data: lines.map((line) => ({ roundId: round.id, voter, proposalIndex: line.index, percent: line.percent })),
      });
      const card = {
        weight: weight.toString(),
        message: signed?.message ?? null,
        signature: signed?.signature ?? null,
        signedAt: signed?.at ?? new Date(),
      };
      await tx.card.upsert({ where: { roundId_voter: { roundId: round.id, voter } }, create: { roundId: round.id, voter, ...card }, update: card });
      await recountCrowd(tx, round.id, round.proposals);
      await tx.voter.upsert({ where: { id: voter }, create: { id: voter, name: nicknameFor(voter) }, update: {} });
      return "saved" as const;
    });
    if (outcome === "closed") return c.json({ error: "Today's picks are closed. A new slate opens shortly." }, 409);
    if (outcome === "stale") return c.json({ error: "A newer card from this wallet is already saved." }, 409);

    const refreshed = await prisma.round.findUnique({ where: { id: round.id }, include: fullRound });
    return c.json(refreshed ? await toRoundView(refreshed) : null);
  });

  /** The round's balance checks: commitment now, seed, times, and final weights once the form locks. */
  app.get("/rounds/:id/snapshot", async (c) => {
    const id = Number(c.req.param("id"));
    const audit = Number.isInteger(id) ? await snapshotAudit(id) : null;
    return audit ? c.json(audit) : c.json({ error: "unknown round" }, 404);
  });

  /** Every card filed for a closed round, with signatures, so anyone can recompute the tally. */
  app.get("/rounds/:id/cards", async (c) => {
    const id = Number(c.req.param("id"));
    const round = Number.isInteger(id) ? await prisma.round.findUnique({ where: { id } }) : null;
    if (!round) return c.json({ error: "unknown round" }, 404);
    if (round.status === "open") return c.json({ error: "Cards are published once the form locks." }, 409);
    const [cards, lines, names] = await Promise.all([
      prisma.card.findMany({ where: { roundId: id }, orderBy: { voter: "asc" } }),
      prisma.paperVote.findMany({ where: { roundId: id } }),
      prisma.voter.findMany({ select: { id: true, name: true } }),
    ]);
    const nameOf = new Map(names.map((row) => [row.id, row.name]));
    const linesBy = new Map<string, typeof lines>();
    for (const line of lines) linesBy.set(line.voter, [...(linesBy.get(line.voter) ?? []), line]);
    return c.json({
      roundId: id,
      cardsRoot: round.cardsRoot,
      cards: cards.map((card) => ({
        // Practice ids are bearer secrets, so only wallets are shown as-is.
        voter: isPracticeVoter(card.voter) ? `practice:${createHash("sha256").update(card.voter).digest("hex").slice(0, 12)}` : card.voter,
        name: nameOf.get(card.voter) ?? nicknameFor(card.voter),
        weight: card.weight,
        allocations: Object.fromEntries((linesBy.get(card.voter) ?? []).map((line) => [String(line.proposalIndex), line.percent])),
        signedAt: card.signedAt.toISOString(),
        message: card.message,
        signature: card.signature,
      })),
    });
  });

  app.post("/voter/name", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { voter?: unknown; name?: unknown; signedAt?: unknown; signature?: unknown; site?: unknown } | null;
    const voter = typeof body?.voter === "string" ? body.voter : "";
    if (!isVoterId(voter)) return c.json({ error: "voter is required" }, 400);
    const name = cleanNickname(typeof body?.name === "string" ? body.name : "");
    if (!name) return c.json({ error: "Use 2 to 24 letters, numbers, or spaces." }, 400);
    // Practice ids are bearer secrets for a browser, and they mean nothing once the token is live.
    if (config.executionMode === "live" && isPracticeVoter(voter)) return c.json({ error: "Connect a wallet to pick a name." }, 403);
    // Wallet addresses are public, so renaming one takes that wallet's signature.
    let signedName: Date | null = null;
    if (!isPracticeVoter(voter)) {
      const at = verifyName(voter, name, body?.signedAt, body?.signature, body?.site);
      if (typeof at === "string") return c.json({ error: at }, 401);
      const wait = walletWrites(voter);
      if (wait !== null) {
        c.header("Retry-After", String(wait));
        return c.json({ error: TOO_FAST }, 429);
      }
      signedName = at;
      // A rename signed earlier than the name now saved is a replay of an older one, so it can't take effect.
      const saved = await prisma.voter.findUnique({ where: { id: voter }, select: { nameSignedAt: true } });
      if (saved?.nameSignedAt && at <= saved.nameSignedAt) return c.json({ error: "A newer name from this wallet is already saved." }, 409);
    }
    await prisma.voter.upsert({
      where: { id: voter },
      create: { id: voter, name, nameSignedAt: signedName },
      update: { name, nameSignedAt: signedName ?? undefined },
    });
    invalidateScoreboard();
    return c.json({ name });
  });

  app.get("/leaderboard", async (c) => {
    const voter = c.req.query("voter") ?? "";
    const rows = await scoreboard();
    const ranked: LeaderRow[] = rows.map((row, position) => ({ ...row.view, rank: position + 1, isYou: row.voter === voter }));
    return c.json({ rows: ranked.slice(0, 20), you: ranked.find((row) => row.isYou) ?? null });
  });

  app.get("/me", async (c) => {
    const voter = c.req.query("voter") ?? "";
    if (!isVoterId(voter)) return c.json({ error: "voter is required" }, 400);
    const votes = await prisma.paperVote.findMany({ where: { voter }, orderBy: { roundId: "desc" } });
    const roundIds = [...new Set(votes.map((vote) => vote.roundId))];
    const rounds = await prisma.round.findMany({ where: { id: { in: roundIds } }, include: { proposals: true }, orderBy: { id: "desc" } });
    const ranking = await scoreboard();
    const position = ranking.findIndex((row) => row.voter === voter);
    const proof = readProof(c);
    const mayRead = mayReadPicks(voter, proof.signedAt, proof.signature, proof.site);
    // Without a read, today's card isn't listed at all, not even as a stub: a listing would say whether this wallet picked.
    const openRound = mayRead ? null : await prisma.round.findFirst({ where: { status: "open" }, select: { id: true } });
    const view: MeView = {
      name: await voterName(voter),
      score: position >= 0 ? ranking[position].view.score : 0,
      rank: position >= 0 ? position + 1 : null,
      openDayHidden: openRound !== null,
      rounds: rounds
        .filter((round) => mayRead || round.status !== "open")
        .map((round) => {
        const picks = votes
          .filter((vote) => vote.roundId === round.id)
          .flatMap((vote) => {
            const proposal = round.proposals.find((item) => item.index === vote.proposalIndex);
            if (!proposal) return [];
            return [
              {
                index: proposal.index,
                team: proposal.team,
                teamAbbr: proposal.teamAbbr,
                teamLogo: proposal.teamLogo,
                teamColor: proposal.teamColor,
                opponent: proposal.opponent,
                gameStart: proposal.gameStart.toISOString(),
                percent: vote.percent,
                result: proposal.result,
                price: proposal.price,
              },
            ];
          })
          .sort((a, b) => b.percent - a.percent);
        const resolved = picks.filter((pick) => pick.result !== null);
        return {
          roundId: round.id,
          status: round.status,
          endTs: round.endTs.toISOString(),
          score: resolved.length === 0 ? null : round2(resolved.reduce((sum, pick) => sum + pickScore(pick.percent, pick.price, pick.result), 0)),
          picks,
        };
      }),
    };
    return c.json(view);
  });

  app.get("/stats", async (c) => {
    const [bets, rounds, pickers] = await Promise.all([
      prisma.bet.findMany({ select: { status: true, stakeUsdc: true, payoutUsdc: true } }),
      prisma.round.count({ where: { status: { in: ["executed", "settled"] } } }),
      prisma.paperVote.findMany({ distinct: ["voter"], select: { voter: true } }),
    ]);
    const settled = bets.filter((bet) => bet.status !== "pending");
    const view: StatsView = {
      rounds,
      linesWon: bets.filter((bet) => bet.status === "won").length,
      linesLost: bets.filter((bet) => bet.status === "lost").length,
      stakedUsdc: settled.reduce((sum, bet) => sum + BigInt(bet.stakeUsdc), 0n).toString(),
      paidUsdc: settled.reduce((sum, bet) => sum + BigInt(bet.payoutUsdc), 0n).toString(),
      pickers: pickers.length,
    };
    return c.json(view);
  });

  app.get("/treasury", async (c) => {
    const [open, rounds] = await Promise.all([
      prisma.round.findFirst({ where: { status: "open" }, orderBy: { id: "desc" } }),
      prisma.round.findMany({
        where: { status: { in: ["executed", "settled"] } },
        orderBy: { id: "asc" },
        include: { bets: true, proposals: { select: { index: true, sport: true } } },
      }),
    ]);
    const latest = open ?? rounds[rounds.length - 1] ?? null;
    let staked = 0n;
    let returned = 0n;
    let toTreasury = 0n;
    let toHolders = 0n;
    let multiples = 0;
    let winners = 0;
    const sports = new Map<string, { stakedUsdc: bigint; returnedUsdc: bigint; won: number; lost: number }>();
    const days: TreasuryDay[] = [];
    for (const round of rounds) {
      const graded = round.bets.every((bet) => bet.status !== "pending");
      const back = graded ? round.bets.reduce((sum, bet) => sum + BigInt(bet.payoutUsdc), 0n) : 0n;
      days.push({
        roundId: round.id,
        endTs: round.endTs.toISOString(),
        status: round.status,
        stakeUsdc: round.stakeUsdc,
        returnedUsdc: back.toString(),
        lines: round.bets.length,
        won: round.bets.filter((bet) => bet.status === "won").length,
        lost: round.bets.filter((bet) => bet.status === "lost").length,
        void: round.bets.filter((bet) => bet.status === "void").length,
        skipped: round.bets.filter((bet) => bet.status === "skipped").length,
        pending: round.bets.filter((bet) => bet.status === "pending").length,
      });
      if (!graded) continue;
      staked += BigInt(round.stakeUsdc);
      returned += back;
      if (round.status === "settled") {
        toHolders += BigInt(round.payoutUsdc);
        toTreasury += BigInt(round.carryOutUsdc);
      }
      for (const bet of round.bets) {
        const sport = round.proposals.find((proposal) => proposal.index === bet.proposalIndex)?.sport ?? "other";
        const row = sports.get(sport) ?? { stakedUsdc: 0n, returnedUsdc: 0n, won: 0, lost: 0 };
        row.stakedUsdc += BigInt(bet.stakeUsdc);
        row.returnedUsdc += BigInt(bet.payoutUsdc);
        if (bet.status === "won") row.won += 1;
        if (bet.status === "lost") row.lost += 1;
        sports.set(sport, row);
        if (bet.status === "won" && bet.entryPrice > 0) {
          multiples += 1 / bet.entryPrice;
          winners += 1;
        }
      }
    }
    // Today's bet isn't placed until the form closes, so the day shows at the pot the close will bet, still running.
    if (open) {
      const planned = lamportsToUsdc(BigInt(open.dailyFeeLamports), await solUsd()) + (await pendingCarry(open.id));
      days.push({
        roundId: open.id,
        endTs: open.endTs.toISOString(),
        status: "open",
        stakeUsdc: planned.toString(),
        returnedUsdc: "0",
        lines: 0,
        won: 0,
        lost: 0,
        void: 0,
        skipped: 0,
        pending: 0,
      });
    }
    const gradedDays = days.filter((day) => day.pending === 0 && day.lines > 0);
    const view: TreasuryView = {
      treasuryLamports: latest?.treasuryLamports ?? "0",
      dailyFeeLamports: open?.dailyFeeLamports ?? "0",
      carryUsdc: open ? (await pendingCarry(open.id)).toString() : "0",
      solUsd: open ? await solUsd() : (latest?.solUsd ?? 0),
      days: days.slice(-60),
      totals: {
        stakedUsdc: staked.toString(),
        returnedUsdc: returned.toString(),
        toHoldersUsdc: toHolders.toString(),
        toTreasuryUsdc: toTreasury.toString(),
        linesWon: days.reduce((sum, day) => sum + day.won, 0),
        linesLost: days.reduce((sum, day) => sum + day.lost, 0),
        winningDays: gradedDays.filter((day) => BigInt(day.returnedUsdc) > BigInt(day.stakeUsdc)).length,
        gradedDays: gradedDays.length,
        avgWinMultiple: winners > 0 ? multiples / winners : 0,
      },
      sports: [...sports.entries()]
        .map(([sport, row]) => ({
          sport: sport as TreasuryView["sports"][number]["sport"],
          stakedUsdc: row.stakedUsdc.toString(),
          returnedUsdc: row.returnedUsdc.toString(),
          won: row.won,
          lost: row.lost,
        }))
        .sort((a, b) => Number(BigInt(b.stakedUsdc) - BigInt(a.stakedUsdc))),
    };
    return c.json(view);
  });

  // Each claim lookup reads the chain, so a visitor gets a modest number of them a minute.
  app.get("/claim", rateLimit({ windowMs: 60_000, max: 60, key: (c) => `claim:${clientAddress(c)}` }));
  app.get("/claim", async (c) => {
    const raw = c.req.query("wallet");
    const wallet = raw && isPubkey(raw) ? raw : null;
    const wins = await prisma.round.findMany({
      where: { status: "settled", NOT: { payoutUsdc: "0" } },
      orderBy: { id: "asc" },
    });
    const claims: ClaimView["claims"] = [];
    let distributed = 0n;
    for (const round of wins) {
      const tree = await settledTree(round.id, BigInt(round.payoutUsdc));
      if (!tree) continue;
      distributed += BigInt(round.payoutUsdc);
      const mine = wallet ? tree.entries.find((entry) => entry.wallet === wallet) : undefined;
      if (!mine || mine.share <= 0n) continue;
      claims.push({
        roundId: round.id,
        amount: mine.share.toString(),
        proof: mine.proof.map((node) => Buffer.from(node).toString("hex")),
      });
    }
    // A round already claimed on chain would fail if submitted again, so it isn't offered.
    if (wallet && claims.length > 0) {
      // If the chain can't say which days are already collected, offer none: a day collected twice fails the whole batch.
      const done = await claimedRounds(wallet, claims.map((claim) => claim.roundId)).catch(() => null);
      if (done === null) return c.json({ error: "Couldn't check which days you've already collected. Try again in a moment." }, 503);
      claims.splice(0, claims.length, ...claims.filter((claim) => !done.has(claim.roundId)));
    }
    const view: ClaimView = {
      wallet,
      claimableUsdc: claims.reduce((sum, claim) => sum + BigInt(claim.amount), 0n).toString(),
      totalDistributedUsdc: distributed.toString(),
      claims,
    };
    return c.json(view);
  });

  return app;
}

type Turnout = { voters: number; weight: number };

/** Distinct voters per round and the sum of their card weights, in one query. */
async function voterCounts(roundIds: number[]): Promise<Map<number, Turnout>> {
  if (roundIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ roundId: number; voters: bigint; weight: number }[]>`
    SELECT v."roundId", COUNT(*) AS voters, SUM(COALESCE(c.weight, '1')::numeric)::float8 AS weight
    FROM (SELECT DISTINCT "roundId", voter FROM "PaperVote" WHERE "roundId" = ANY(${roundIds})) v
    LEFT JOIN "Card" c ON c."roundId" = v."roundId" AND c.voter = v.voter
    GROUP BY v."roundId"`;
  return new Map(rows.map((row) => [row.roundId, { voters: Number(row.voters), weight: Number(row.weight) }]));
}

/**
 * The games an open round still takes picks on. A game that starts at the lock
 * or just after can't be bet, so it's left off the board and refused on the card.
 */
function biddable(round: Pick<Round, "endTs"> & { proposals: Proposal[] }): Proposal[] {
  return round.proposals.filter((proposal) => canBeBet(proposal.gameStart.getTime(), round.endTs.getTime()));
}

async function toRoundView(round: FullRound, turnout?: Turnout): Promise<RoundView> {
  turnout ??= (await voterCounts([round.id])).get(round.id) ?? { voters: 0, weight: 0 };
  // Until enough people have picked, an open day's room numbers would be one person's card, so they stay hidden.
  const roomShown = round.status !== "open" || turnout.voters >= ROOM_OPENS_AT_PICKERS;
  return {
    roundId: round.id,
    status: round.status,
    startTs: round.startTs.toISOString(),
    endTs: round.endTs.toISOString(),
    voters: turnout.voters,
    roomShown,
    crowdWeight: turnout.weight,
    sampleCommit: round.sampleCommit,
    treasuryLamports: round.treasuryLamports,
    dailyFeeLamports: round.dailyFeeLamports,
    serverTime: new Date().toISOString(),
    carryUsdc: round.status === "open" ? (await pendingCarry(round.id)).toString() : round.carryInUsdc,
    // Open rounds value the stake at today's price; closed rounds keep the price they were placed at.
    solUsd: round.status === "open" ? await solUsd() : round.solUsd,
    stakeLamports: round.stakeLamports,
    stakeUsdc: round.stakeUsdc,
    payoutUsdc: round.payoutUsdc,
    proposals: (round.status === "open" ? biddable(round) : round.proposals).map((proposal) => ({
      index: proposal.index,
      game: proposal.game,
      sport: proposal.sport,
      league: proposal.league,
      leagueName: proposal.leagueName,
      conditionId: proposal.conditionId,
      outcomeIndex: proposal.outcomeIndex,
      team: proposal.team,
      teamAbbr: proposal.teamAbbr,
      teamLogo: proposal.teamLogo,
      teamColor: proposal.teamColor,
      teamRecord: proposal.teamRecord,
      opponent: proposal.opponent,
      title: proposal.title,
      gameStart: proposal.gameStart.toISOString(),
      price: proposal.price,
      openPrice: proposal.openPrice ?? proposal.price,
      volume: proposal.volume,
      addedAt: proposal.addedAt.toISOString(),
      // Unrounded, so the Ticket's preview runs the same rule on the same numbers the book will.
      crowd: roomShown ? proposal.crowd : 0,
      result: proposal.result,
      polymarketUrl: proposal.polymarketUrl,
    })),
    bets: round.bets.map((bet) => ({
      index: bet.proposalIndex,
      crowd: round2(bet.crowd),
      stakeShare: bet.stakeShare,
      stakeLamports: bet.stakeLamports,
      stakeUsdc: bet.stakeUsdc,
      entryPrice: bet.entryPrice,
      filled: bet.orderId !== null && bet.status !== "skipped",
      status: bet.status,
      payoutUsdc: bet.payoutUsdc,
    })),
  };
}

type Standing = { voter: string; view: Omit<LeaderRow, "rank" | "isYou"> };
let standings: { at: number; rows: Promise<Standing[]> } | null = null;

/**
 * Every voter with at least one graded pick, best first. Scores only move when
 * results land or someone renames, so a short cache keeps the full scan off hot paths.
 */
function scoreboard(): Promise<Standing[]> {
  if (!standings || Date.now() - standings.at > 30_000) {
    const rows = computeScoreboard();
    standings = { at: Date.now(), rows };
    rows.catch(() => {
      standings = null;
    });
  }
  return standings.rows;
}

export function invalidateScoreboard(): void {
  standings = null;
}

async function computeScoreboard(): Promise<Standing[]> {
  const [votes, graded, names] = await Promise.all([
    prisma.paperVote.findMany({ where: { round: { status: { not: "open" } } } }),
    prisma.proposal.findMany({
      where: { result: { not: null }, round: { status: { not: "open" } } },
      select: { roundId: true, index: true, price: true, result: true },
    }),
    prisma.voter.findMany(),
  ]);
  const byKey = new Map(graded.map((proposal) => [`${proposal.roundId}:${proposal.index}`, proposal]));
  const nameOf = new Map(names.map((row) => [row.id, row.name]));
  const totals = new Map<string, { score: number; rounds: Set<number>; hits: number; picks: number }>();
  for (const vote of votes) {
    const proposal = byKey.get(`${vote.roundId}:${vote.proposalIndex}`);
    if (!proposal) continue;
    const entry = totals.get(vote.voter) ?? { score: 0, rounds: new Set<number>(), hits: 0, picks: 0 };
    entry.score += pickScore(vote.percent, proposal.price, proposal.result);
    entry.rounds.add(vote.roundId);
    if (proposal.result !== "void") entry.picks += 1;
    if (proposal.result === "won") entry.hits += 1;
    totals.set(vote.voter, entry);
  }
  return [...totals.entries()]
    .map(([voter, entry]) => ({
      voter,
      view: {
        name: nameOf.get(voter) ?? nicknameFor(voter),
        score: round2(entry.score),
        rounds: entry.rounds.size,
        hits: entry.hits,
        picks: entry.picks,
      },
    }))
    // Equal scores and hits are ordered by wallet, so a rank can't change between reads with nothing new to score.
    .sort((a, b) => b.view.score - a.view.score || b.view.hits - a.view.hits || (a.voter < b.voter ? -1 : a.voter > b.voter ? 1 : 0));
}

async function voterName(voter: string): Promise<string> {
  const row = await prisma.voter.findUnique({ where: { id: voter } });
  return row?.name ?? nicknameFor(voter);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * What a wallet's picks count for on a day: its holdings once the day has a
 * holder snapshot (the token is live), or 1 for every wallet before that,
 * when there are no holdings to weigh.
 */
async function walletWeight(roundId: number, wallet: string): Promise<bigint> {
  const snapshotted = config.executionMode === "live" || (await prisma.holderSnapshot.count({ where: { roundId } })) > 0;
  if (!snapshotted) return 1n;
  return (await snapshotWeight(roundId, wallet)) ?? 0n;
}

/** A settled day's claim tree never changes, so it's built once per day and reused for every request. */
const settledTrees = new Map<string, Promise<Awaited<ReturnType<typeof roundDistribution>>>>();
function settledTree(roundId: number, payout: bigint) {
  const key = `${roundId}:${payout}`;
  let tree = settledTrees.get(key);
  if (!tree) {
    tree = roundDistribution(roundId, payout);
    // A failed build shouldn't be remembered.
    tree.catch(() => settledTrees.delete(key));
    settledTrees.set(key, tree);
  }
  return tree;
}
