import { prisma } from "../db";
import { config } from "../config";
import { fetchSportsMarkets } from "../polymarket/gamma";
import { placeOutcomeBuy } from "../polymarket/clob";
import { redeemWinningShares } from "../polymarket/redeem";
import { createDepositAddresses, createWithdrawAddresses, waitForBridge } from "../polymarket/bridge";
import { depositCreatorSurplus } from "../solana/treasury";
import type { Sport } from "@prisma/client";

let ticking = false;

export async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    await ingestMarkets();
    await depositCreatorSurplus().catch((error: unknown) => {
      console.warn("creator fee sweep skipped", error);
    });
    await closeExpiredRound();
  } finally {
    ticking = false;
  }
}

async function ingestMarkets(): Promise<void> {
  try {
    const markets = await fetchSportsMarkets();
    for (const market of markets) {
      await prisma.market.upsert({
        where: { conditionId: market.conditionId },
        update: {
          yesPrice: market.yesPrice,
          noPrice: market.noPrice,
          active: true,
          question: market.question,
          matchup: market.matchup,
        },
        create: {
          conditionId: market.conditionId,
          sport: market.sport as Sport,
          league: market.league,
          question: market.question,
          eventSlug: market.eventSlug,
          matchup: market.matchup,
          outcomeYes: market.outcomeYes,
          outcomeNo: market.outcomeNo,
          yesTokenId: market.yesTokenId,
          noTokenId: market.noTokenId,
          yesPrice: market.yesPrice,
          noPrice: market.noPrice,
          negRisk: market.negRisk,
          endDate: market.endDate,
        },
      });
    }
    if (config.executionMode === "live") {
      await ensureLiveRound();
    }
  } catch (error) {
    console.warn("market ingest skipped", error);
  }
}

async function ensureLiveRound(): Promise<void> {
  const open = await prisma.round.findFirst({ where: { status: "open" } });
  if (open) return;
  const markets = await prisma.market.findMany({ where: { active: true }, orderBy: { updatedAt: "desc" } });
  const picked = ["nfl", "mlb", "nba", "soccer"].flatMap((sport) =>
    markets.filter((market) => market.sport === sport).slice(0, config.proposalsPerSport),
  );
  if (picked.length === 0) return;
  const latest = await prisma.round.findFirst({ orderBy: { id: "desc" } });
  const id = (latest?.id ?? 0) + 1;
  const now = new Date();
  await prisma.round.create({
    data: {
      id,
      status: "open",
      startTs: now,
      endTs: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      treasuryLamports: "0",
      dailyFeeLamports: "0",
      proposals: {
        create: picked.map((market, index) => ({
          index,
          sport: market.sport,
          conditionId: market.conditionId,
          question: market.question,
          eventSlug: market.eventSlug,
          matchup: market.matchup,
          outcomeLabel: market.outcomeYes,
          outcomeIndex: 0,
          yesPrice: market.yesPrice,
          noPrice: market.noPrice,
          yesTokenId: market.yesTokenId,
          noTokenId: market.noTokenId,
          negRisk: market.negRisk,
          polymarketUrl: `https://polymarket.com/event/${market.eventSlug}`,
        })),
      },
    },
  });
}

async function closeExpiredRound(): Promise<void> {
  const round = await prisma.round.findFirst({
    where: { status: "open", endTs: { lte: new Date() } },
    include: { proposals: true },
  });
  if (!round) return;

  const tallies = new Map<number, bigint>();
  for (const proposal of round.proposals) {
    tallies.set(proposal.index, BigInt(proposal.votes));
  }
  let best = 0n;
  let winner: number | null = null;
  let tie = false;
  for (const [index, votes] of tallies) {
    if (votes > best) {
      best = votes;
      winner = index;
      tie = false;
    } else if (votes === best && votes > 0n) {
      tie = true;
    }
  }

  if (tie || winner == null || best === 0n) {
    await prisma.round.update({
      where: { id: round.id },
      data: { status: "cancelled", winningIndex: null, stakeLamports: "0" },
    });
    return;
  }

  const winning = round.proposals.find((proposal) => proposal.index === winner);
  if (!winning) return;
  const stake = round.dailyFeeLamports;
  await prisma.round.update({
    where: { id: round.id },
    data: { status: "executed", winningIndex: winner, stakeLamports: stake },
  });

  if (config.executionMode === "live") {
    await executeLive(round.id, winning, stake);
  } else {
    const order = await placeOutcomeBuy({
      conditionId: winning.conditionId,
      tokenId: winning.outcomeIndex === 0 ? winning.yesTokenId : winning.noTokenId,
      negRisk: winning.negRisk,
      usdcAmount: Number(stake) / 1e9,
    });
    const sol = Number(stake) / 1e9;
    const payout = Math.round(sol * 150 * 1.4 * 1e6).toString();
    await redeemWinningShares({
      conditionId: `0x${winning.conditionId.replace(/^0x/, "").padStart(64, "0")}` as `0x${string}`,
      outcomeIndex: winning.outcomeIndex,
    });
    await prisma.execution.create({
      data: {
        roundId: round.id,
        mode: "paper",
        orderId: order.orderId,
        bridgeStatus: "COMPLETED",
        detail: "simulated fill",
      },
    });
    await prisma.settlement.create({
      data: { roundId: round.id, won: true, payoutUsdc: payout },
    });
    await prisma.round.update({
      where: { id: round.id },
      data: { status: "settled_win", payoutUsdc: payout },
    });
  }
}

async function executeLive(
  roundId: number,
  winning: {
    conditionId: string;
    outcomeIndex: number;
    yesTokenId: string;
    noTokenId: string;
    negRisk: boolean;
  },
  stake: string,
): Promise<void> {
  const polygonWallet = process.env.POLYGON_WALLET as `0x${string}` | undefined;
  if (!polygonWallet || !config.dividendUsdcAccount) {
    throw new Error("live execution needs POLYGON_WALLET and DIVIDEND_USDC_ACCOUNT");
  }
  const deposit = await createDepositAddresses(polygonWallet);
  const arrived = await waitForBridge(deposit.svm);
  const order = await placeOutcomeBuy({
    conditionId: winning.conditionId,
    tokenId: winning.outcomeIndex === 0 ? winning.yesTokenId : winning.noTokenId,
    negRisk: winning.negRisk,
    usdcAmount: Number(stake) / 1e9,
  });
  const redeemTx = await redeemWinningShares({
    conditionId: `0x${winning.conditionId}` as `0x${string}`,
    outcomeIndex: winning.outcomeIndex,
  });
  const withdraw = await createWithdrawAddresses({
    polygonWallet,
    recipientAddr: config.dividendUsdcAccount,
  });
  await waitForBridge(withdraw.evm);
  await prisma.execution.create({
    data: {
      roundId,
      mode: "live",
      orderId: order.orderId,
      bridgeStatus: arrived.status ?? "COMPLETED",
      signature: redeemTx,
      detail: `svm deposit ${deposit.svm}`,
    },
  });
}
