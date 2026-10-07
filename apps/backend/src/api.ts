import { Hono } from "hono";
import { cors } from "hono/cors";
import { Sport } from "@prisma/client";
import { buildMerkle, hashLeaf, isSportCategory, proRataShares, type ClaimView, type HistoryRow, type RoundView } from "@dao-bet/shared";
import { PublicKey } from "@solana/web3.js";
import { prisma } from "./db";

const proposalSelect = {
  index: true,
  sport: true,
  conditionId: true,
  question: true,
  eventSlug: true,
  matchup: true,
  outcomeLabel: true,
  outcomeIndex: true,
  yesPrice: true,
  noPrice: true,
  votes: true,
  polymarketUrl: true,
} as const;

export function createApp(): Hono {
  const app = new Hono();
  app.use("*", cors());

  app.get("/health", (c) => c.json({ ok: true }));

  app.get("/rounds/current", async (c) => {
    const round = await prisma.round.findFirst({
      where: { status: "open" },
      orderBy: { id: "desc" },
      include: { proposals: { orderBy: { index: "asc" }, select: proposalSelect } },
    });
    if (!round) return c.json(null);
    const view: RoundView = {
      roundId: round.id,
      status: round.status,
      startTs: round.startTs.toISOString(),
      endTs: round.endTs.toISOString(),
      treasuryLamports: round.treasuryLamports,
      dailyFeeLamports: round.dailyFeeLamports,
      stakeLamports: round.stakeLamports,
      proposals: round.proposals,
    };
    return c.json(view);
  });

  app.get("/markets", async (c) => {
    const sport = c.req.query("sport");
    const markets = await prisma.market.findMany({
      where: {
        active: true,
        ...(sport && isSportCategory(sport) ? { sport: sport as Sport } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: 40,
    });
    return c.json(markets);
  });

  app.get("/rounds/history", async (c) => {
    const rounds = await prisma.round.findMany({
      where: { status: { not: "open" } },
      orderBy: { id: "desc" },
      include: {
        proposals: { orderBy: { index: "asc" }, select: proposalSelect },
      },
    });
    const rows: HistoryRow[] = rounds.flatMap((round) => {
      const winning =
        round.winningIndex == null
          ? round.proposals[0]
          : round.proposals.find((proposal) => proposal.index === round.winningIndex);
      if (!winning) return [];
      const result =
        round.status === "settled_win"
          ? "win"
          : round.status === "cancelled"
            ? "cancelled"
            : "loss";
      return [
        {
          roundId: round.id,
          sport: winning.sport,
          matchup: winning.matchup,
          outcomeLabel: winning.outcomeLabel,
          result,
          stakeLamports: round.stakeLamports,
          payoutUsdc: round.payoutUsdc,
          polymarketUrl: winning.polymarketUrl,
        },
      ];
    });
    return c.json(rows);
  });

  app.get("/claim", async (c) => {
    const wallet = c.req.query("wallet") ?? null;
    const wins = await prisma.round.findMany({
      where: { status: "settled_win" },
      include: { holders: true },
    });
    const total = wins.reduce((sum, round) => sum + BigInt(round.payoutUsdc), 0n);
    const claims: ClaimView["claims"] = [];
    if (wallet && isPubkey(wallet)) {
      for (const round of wins) {
        const holders = round.holders.flatMap((holder) => {
          if (!isPubkey(holder.wallet)) return [];
          return [{ wallet: new PublicKey(holder.wallet).toBytes(), amount: BigInt(holder.amount) }];
        });
        const shares = proRataShares(holders, BigInt(round.payoutUsdc));
        const leaves = shares.map((share) => hashLeaf(share.wallet, share.share));
        if (leaves.length === 0) continue;
        const tree = buildMerkle(leaves);
        const index = holders.findIndex((holder) => new PublicKey(holder.wallet).toBase58() === wallet);
        if (index < 0 || shares[index].share <= 0n) continue;
        claims.push({
          roundId: round.id,
          amount: shares[index].share.toString(),
          proof: tree.proofs[index].map((node) => Buffer.from(node).toString("hex")),
        });
      }
    }
    const claimable = claims.reduce((sum, claim) => sum + BigInt(claim.amount), 0n);
    const view: ClaimView = {
      wallet,
      tokenBalance: null,
      claimableUsdc: claimable.toString(),
      totalDistributedUsdc: total.toString(),
      claims,
    };
    return c.json(view);
  });

  app.get("/proof", async (c) => {
    const wallet = c.req.query("wallet");
    const roundId = Number(c.req.query("roundId"));
    if (!wallet || !isPubkey(wallet) || !Number.isInteger(roundId)) {
      return c.json({ error: "wallet and roundId are required" }, 400);
    }
    const holders = await prisma.holderSnapshot.findMany({ where: { roundId } });
    const parsed = holders.flatMap((holder) => {
      if (!isPubkey(holder.wallet)) return [];
      return [{ wallet: new PublicKey(holder.wallet), amount: BigInt(holder.amount) }];
    });
    const target = parsed.findIndex((holder) => holder.wallet.toBase58() === wallet);
    if (target < 0) return c.json({ error: "wallet is not in this round snapshot" }, 404);
    const tree = buildMerkle(parsed.map((holder) => hashLeaf(holder.wallet.toBytes(), holder.amount)));
    return c.json({
      roundId,
      weight: parsed[target].amount.toString(),
      root: Buffer.from(tree.root).toString("hex"),
      proof: tree.proofs[target].map((node) => Array.from(node)),
    });
  });

  return app;
}

function isPubkey(value: string): boolean {
  try {
    const key = new PublicKey(value);
    return PublicKey.isOnCurve(key.toBytes()) || key.toBase58() === value;
  } catch {
    return false;
  }
}
