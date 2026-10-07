import { categorizeSport, type SportCategory } from "@dao-bet/shared";
import { config } from "../config";

export type IngestedMarket = {
  conditionId: string;
  sport: SportCategory;
  league: string;
  question: string;
  eventSlug: string;
  matchup: string;
  outcomeYes: string;
  outcomeNo: string;
  yesTokenId: string;
  noTokenId: string;
  yesPrice: number;
  noPrice: number;
  negRisk: boolean;
  endDate: Date | null;
};

type GammaSport = {
  sport?: string;
  name?: string;
  primaryTagId?: number | string;
};

type GammaMarket = {
  conditionId?: string;
  condition_id?: string;
  question?: string;
  slug?: string;
  sportsMarketType?: string;
  outcomes?: string | string[];
  outcomePrices?: string | string[];
  clobTokenIds?: string | string[];
  negRisk?: boolean;
  endDate?: string;
  events?: { slug?: string; title?: string }[];
};

export async function fetchSportsMarkets(): Promise<IngestedMarket[]> {
  const sports = (await getJson(`${config.gammaUrl}/sports`)) as GammaSport[];
  const wanted = sports.filter((sport) => categorizeSport(sport.sport ?? ""));
  const markets: IngestedMarket[] = [];

  for (const sport of wanted) {
    const category = categorizeSport(sport.sport ?? "");
    if (!category || sport.primaryTagId == null) continue;
    const events = (await getJson(
      `${config.gammaUrl}/events?tag_id=${sport.primaryTagId}&active=true&closed=false&limit=20`,
    )) as { markets?: GammaMarket[]; slug?: string; title?: string }[];

    for (const event of events) {
      for (const market of event.markets ?? []) {
        const parsed = parseMarket(market, category, sport.sport ?? category, event);
        if (parsed) markets.push(parsed);
      }
    }
  }

  return markets;
}

function parseMarket(
  market: GammaMarket,
  sport: SportCategory,
  league: string,
  event: { slug?: string; title?: string },
): IngestedMarket | null {
  const kind = (market.sportsMarketType ?? "").toLowerCase();
  if (kind && kind !== "moneyline") return null;
  const question = market.question ?? "";
  if (/spread|total|over\/under|o\/u|both teams/i.test(question)) return null;

  const conditionId = (market.conditionId ?? market.condition_id ?? "").replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(conditionId)) return null;

  const outcomes = asArray(market.outcomes);
  const prices = asArray(market.outcomePrices).map((price) => Number(price));
  const tokens = asArray(market.clobTokenIds);
  if (outcomes.length < 2 || tokens.length < 2 || prices.length < 2) return null;
  if (!Number.isFinite(prices[0]) || !Number.isFinite(prices[1])) return null;

  const slug = market.slug || event.slug || conditionId.slice(0, 12);
  return {
    conditionId: conditionId.toLowerCase(),
    sport,
    league,
    question,
    eventSlug: slug,
    matchup: event.title || question,
    outcomeYes: outcomes[0],
    outcomeNo: outcomes[1],
    yesTokenId: tokens[0],
    noTokenId: tokens[1],
    yesPrice: prices[0],
    noPrice: prices[1],
    negRisk: Boolean(market.negRisk),
    endDate: market.endDate ? new Date(market.endDate) : null,
  };
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) {
    throw new Error(`gamma ${response.status} for ${url}`);
  }
  return response.json();
}

function asArray(value: string | string[] | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
