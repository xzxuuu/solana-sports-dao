import { Sport } from "@prisma/client";
import { prisma } from "./db";

const HOUR = 60 * 60 * 1000;

type SeedMarket = {
  sport: Sport;
  league: string;
  matchup: string;
  question: string;
  eventSlug: string;
  yes: string;
  no: string;
  yesPrice: number;
  noPrice: number;
};

const SLATE: SeedMarket[] = [
  {
    sport: "nfl",
    league: "nfl",
    matchup: "Chiefs vs Bills",
    question: "Will the Chiefs beat the Bills?",
    eventSlug: "nfl-chiefs-bills",
    yes: "Chiefs",
    no: "Bills",
    yesPrice: 0.57,
    noPrice: 0.43,
  },
  {
    sport: "nfl",
    league: "nfl",
    matchup: "49ers vs Eagles",
    question: "Will the 49ers beat the Eagles?",
    eventSlug: "nfl-49ers-eagles",
    yes: "49ers",
    no: "Eagles",
    yesPrice: 0.48,
    noPrice: 0.52,
  },
  {
    sport: "mlb",
    league: "mlb",
    matchup: "Dodgers vs Yankees",
    question: "Will the Dodgers beat the Yankees?",
    eventSlug: "mlb-dodgers-yankees",
    yes: "Dodgers",
    no: "Yankees",
    yesPrice: 0.54,
    noPrice: 0.46,
  },
  {
    sport: "mlb",
    league: "mlb",
    matchup: "Braves vs Phillies",
    question: "Will the Braves beat the Phillies?",
    eventSlug: "mlb-braves-phillies",
    yes: "Braves",
    no: "Phillies",
    yesPrice: 0.51,
    noPrice: 0.49,
  },
  {
    sport: "nba",
    league: "nba",
    matchup: "Celtics vs Knicks",
    question: "Will the Celtics beat the Knicks?",
    eventSlug: "nba-celtics-knicks",
    yes: "Celtics",
    no: "Knicks",
    yesPrice: 0.61,
    noPrice: 0.39,
  },
  {
    sport: "nba",
    league: "nba",
    matchup: "Nuggets vs Lakers",
    question: "Will the Nuggets beat the Lakers?",
    eventSlug: "nba-nuggets-lakers",
    yes: "Nuggets",
    no: "Lakers",
    yesPrice: 0.58,
    noPrice: 0.42,
  },
  {
    sport: "soccer",
    league: "epl",
    matchup: "Arsenal vs Liverpool",
    question: "Will Arsenal beat Liverpool?",
    eventSlug: "epl-arsenal-liverpool",
    yes: "Arsenal",
    no: "Liverpool",
    yesPrice: 0.46,
    noPrice: 0.54,
  },
  {
    sport: "soccer",
    league: "ucl",
    matchup: "Real Madrid vs Barcelona",
    question: "Will Real Madrid beat Barcelona?",
    eventSlug: "ucl-real-madrid-barcelona",
    yes: "Real Madrid",
    no: "Barcelona",
    yesPrice: 0.44,
    noPrice: 0.56,
  },
];

function conditionId(index: number): string {
  return index.toString(16).padStart(64, "0");
}

export async function seedPaperBook(): Promise<void> {
  const existing = await prisma.round.count();
  if (existing > 0) return;

  for (const [index, market] of SLATE.entries()) {
    await prisma.market.create({
      data: {
        conditionId: conditionId(index + 1),
        sport: market.sport,
        league: market.league,
        question: market.question,
        eventSlug: market.eventSlug,
        matchup: market.matchup,
        outcomeYes: market.yes,
        outcomeNo: market.no,
        yesTokenId: `yes-${market.eventSlug}`,
        noTokenId: `no-${market.eventSlug}`,
        yesPrice: market.yesPrice,
        noPrice: market.noPrice,
        negRisk: market.sport === "soccer",
        active: true,
      },
    });
  }

  const now = Date.now();
  await prisma.round.create({
    data: {
      id: 4,
      status: "open",
      startTs: new Date(now - 2 * HOUR),
      endTs: new Date(now + 8 * HOUR),
      treasuryLamports: "18400000000",
      dailyFeeLamports: "1820000000",
      proposals: {
        create: SLATE.map((market, index) => ({
          index,
          sport: market.sport,
          conditionId: conditionId(index + 1),
          question: market.question,
          eventSlug: market.eventSlug,
          matchup: market.matchup,
          outcomeLabel: market.yes,
          outcomeIndex: 0,
          yesPrice: market.yesPrice,
          noPrice: market.noPrice,
          yesTokenId: `yes-${market.eventSlug}`,
          noTokenId: `no-${market.eventSlug}`,
          negRisk: market.sport === "soccer",
          votes: ["820", "410", "260", "190", "640", "220", "510", "300"][index],
          polymarketUrl: `https://polymarket.com/event/${market.eventSlug}`,
        })),
      },
      holders: {
        create: [
          { wallet: "HolderA", amount: "700000000" },
          { wallet: "HolderB", amount: "300000000" },
        ],
      },
    },
  });

  const history = [
    {
      id: 1,
      sport: "nfl" as const,
      matchup: "Ravens vs Bengals",
      outcome: "Ravens",
      slug: "nfl-ravens-bengals",
      won: true,
      stake: "1500000000",
      payout: "2460000",
    },
    {
      id: 2,
      sport: "nba" as const,
      matchup: "Thunder vs Mavericks",
      outcome: "Thunder",
      slug: "nba-thunder-mavericks",
      won: false,
      stake: "980000000",
      payout: "0",
    },
    {
      id: 3,
      sport: "soccer" as const,
      matchup: "Inter vs Milan",
      outcome: "Inter",
      slug: "sea-inter-milan",
      won: true,
      stake: "1210000000",
      payout: "1985000",
    },
  ];

  for (const row of history) {
    await prisma.round.create({
      data: {
        id: row.id,
        status: row.won ? "settled_win" : "settled_loss",
        startTs: new Date(now - (8 - row.id) * 24 * HOUR),
        endTs: new Date(now - (7 - row.id) * 24 * HOUR),
        treasuryLamports: "12000000000",
        dailyFeeLamports: row.stake,
        stakeLamports: row.stake,
        payoutUsdc: row.payout,
        winningIndex: 0,
        proposals: {
          create: {
            index: 0,
            sport: row.sport,
            conditionId: conditionId(100 + row.id),
            question: `Will ${row.outcome} win?`,
            eventSlug: row.slug,
            matchup: row.matchup,
            outcomeLabel: row.outcome,
            outcomeIndex: 0,
            yesPrice: 0.55,
            noPrice: 0.45,
            yesTokenId: `yes-${row.slug}`,
            noTokenId: `no-${row.slug}`,
            votes: "1000",
            polymarketUrl: `https://polymarket.com/event/${row.slug}`,
          },
        },
        settlement: {
          create: { won: row.won, payoutUsdc: row.payout },
        },
      },
    });
  }
}
