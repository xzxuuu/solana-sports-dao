import { type SideResult, type SportCategory } from "@dao-bet/shared";
import { config } from "../config";
import { teamLogo } from "../logos";

/** Leagues the slate draws from, in display priority. */
const LEAGUES: { slug: string; sport: SportCategory }[] = [
  { slug: "nfl", sport: "nfl" },
  { slug: "mlb", sport: "mlb" },
  { slug: "nba", sport: "nba" },
  { slug: "epl", sport: "soccer" },
  { slug: "ucl", sport: "soccer" },
  { slug: "lal", sport: "soccer" },
  { slug: "mls", sport: "soccer" },
];

export type CandidateSide = {
  conditionId: string;
  outcomeIndex: number;
  tokenId: string;
  negRisk: boolean;
  team: string;
  teamAbbr: string;
  teamLogo: string | null;
  teamColor: string | null;
  teamRecord: string | null;
  price: number;
};

/** A game with a buyable winner on each side. */
export type CandidateGame = {
  eventSlug: string;
  sport: SportCategory;
  league: string;
  leagueName: string;
  title: string;
  gameStart: Date;
  /** Dollars traded on the game in the last 24 hours. Slates are drawn busiest first. */
  volume: number;
  /** Order-book depth in dollars on the thinnest market we'd buy into. */
  liquidity: number;
  /** Widest bid-ask spread across those markets, in price (0.01 = one cent). */
  spread: number;
  sides: [CandidateSide, CandidateSide];
};

type GammaSport = { sport?: string; name?: string; primaryTagId?: number | string };

export type GammaTeam = {
  name?: string;
  alias?: string | null;
  abbreviation?: string;
  logo?: string | null;
  color?: string | null;
  record?: string | null;
};

export type GammaMarket = {
  conditionId?: string;
  question?: string;
  sportsMarketType?: string;
  outcomes?: string | string[];
  outcomePrices?: string | string[];
  clobTokenIds?: string | string[];
  negRisk?: boolean;
  gameStartTime?: string;
  acceptingOrders?: boolean;
  closed?: boolean;
  volumeNum?: number;
  volume24hr?: number;
  liquidityNum?: number;
  spread?: number;
  events?: { slug?: string; title?: string; volume?: number; volume24hr?: number }[];
};

export type League = { slug: string; sport: SportCategory; name: string; tagId: string };

const HOUR = 60 * 60 * 1000;
let leagueCache: { at: number; leagues: League[] } | null = null;
const teamCache = new Map<string, { at: number; teams: GammaTeam[] }>();

async function leagues(): Promise<League[]> {
  if (leagueCache && Date.now() - leagueCache.at < 6 * HOUR) return leagueCache.leagues;
  const sports = (await getJson("/sports")) as GammaSport[];
  const bySlug = new Map(sports.map((sport) => [sport.sport ?? "", sport]));
  const found = LEAGUES.flatMap((league) => {
    const sport = bySlug.get(league.slug);
    if (!sport?.primaryTagId) return [];
    return [{ ...league, name: sport.name ?? league.slug.toUpperCase(), tagId: String(sport.primaryTagId) }];
  });
  leagueCache = { at: Date.now(), leagues: found };
  return found;
}

async function teams(league: string): Promise<GammaTeam[]> {
  const cached = teamCache.get(league);
  if (cached && Date.now() - cached.at < 6 * HOUR) return cached.teams;
  try {
    const list = (await getJson(`/teams?league=${league}&limit=500`)) as GammaTeam[];
    teamCache.set(league, { at: Date.now(), teams: Array.isArray(list) ? list : [] });
  } catch (error) {
    console.warn(`team list for ${league} unavailable`, error);
    teamCache.set(league, { at: Date.now(), teams: cached?.teams ?? [] });
  }
  return teamCache.get(league)?.teams ?? [];
}

/** Every open game in any tracked league that starts inside `[from, to)`. */
export async function fetchCandidateGames(from: Date, to: Date): Promise<CandidateGame[]> {
  const games: CandidateGame[] = [];
  for (const league of await leagues()) {
    try {
      const found = await leagueGames(league, from, to);
      for (const game of found) {
        for (const side of game.sides) Object.assign(side, await teamLogo(league.slug, side));
      }
      games.push(...found);
    } catch (error) {
      console.warn(`skipping ${league.slug} this tick`, error);
    }
  }
  return games;
}

async function leagueGames(league: League, from: Date, to: Date): Promise<CandidateGame[]> {
  // Game markets end at kickoff, so the end-date filter keeps the response small.
  const query = new URLSearchParams({
    sports_market_types: "moneyline",
    closed: "false",
    tag_id: league.tagId,
    limit: "300",
    order: "gameStartTime",
    ascending: "true",
    end_date_min: new Date(from.getTime() - 6 * HOUR).toISOString(),
    end_date_max: new Date(to.getTime() + 6 * HOUR).toISOString(),
  });
  const markets = (await getJson(`/markets?${query}`)) as GammaMarket[];
  return parseLeagueGames(league, markets, await teams(league.slug), from, to);
}

/** Turn one league's moneyline markets into two-sided games starting inside `[from, to)`. */
export function parseLeagueGames(
  league: League,
  markets: GammaMarket[],
  roster: GammaTeam[],
  from: Date,
  to: Date,
): CandidateGame[] {
  const byEvent = new Map<string, GammaMarket[]>();
  for (const market of markets) {
    const slug = market.events?.[0]?.slug;
    if (!slug) continue;
    byEvent.set(slug, [...(byEvent.get(slug) ?? []), market]);
  }

  const games: CandidateGame[] = [];
  for (const [slug, eventMarkets] of byEvent) {
    const game =
      league.sport === "soccer"
        ? soccerGame(league, slug, eventMarkets, roster)
        : headToHeadGame(league, slug, eventMarkets, roster);
    if (!game) continue;
    if (game.gameStart < from || game.gameStart >= to) continue;
    games.push(game);
  }
  return games;
}

/** US leagues list one market per game whose two outcomes are the two teams. */
function headToHeadGame(league: League, slug: string, markets: GammaMarket[], roster: GammaTeam[]): CandidateGame | null {
  const market = markets.find((item) => {
    const outcomes = asArray(item.outcomes);
    return outcomes.length === 2 && !outcomes.includes("Yes") && isTradable(item);
  });
  if (!market) return null;
  const outcomes = asArray(market.outcomes);
  const prices = asArray(market.outcomePrices).map(Number);
  const tokens = asArray(market.clobTokenIds);
  const conditionId = normalizeCondition(market.conditionId);
  const gameStart = parseTime(market.gameStartTime);
  if (!conditionId || !gameStart || tokens.length !== 2 || !prices.every(isOpenPrice)) return null;
  const abbrs = slugAbbreviations(slug);
  const sides = outcomes.map((label, index) => {
    const team = findTeam(roster, label, abbrs[index]);
    return {
      conditionId,
      outcomeIndex: index,
      tokenId: tokens[index],
      negRisk: Boolean(market.negRisk),
      ...teamFields(team, label, abbrs[index]),
      price: prices[index],
    };
  }) as [CandidateSide, CandidateSide];
  return {
    eventSlug: slug,
    sport: league.sport,
    league: league.slug,
    leagueName: league.name,
    title: market.events?.[0]?.title ?? `${outcomes[0]} vs. ${outcomes[1]}`,
    gameStart,
    volume: dayVolume(market),
    liquidity: Number(market.liquidityNum ?? 0),
    spread: Number(market.spread ?? 0),
    sides,
  };
}

/**
 * Soccer lists three yes/no markets per game: home win, draw, away win. A side
 * here is the "Yes" token of one team's win market, so a draw loses both sides.
 */
function soccerGame(league: League, slug: string, markets: GammaMarket[], roster: GammaTeam[]): CandidateGame | null {
  const title = markets[0]?.events?.[0]?.title ?? "";
  const wins = markets.flatMap((market) => {
    const name = /^Will (.+?) win\b/i.exec(market.question ?? "")?.[1];
    if (!name || !isTradable(market)) return [];
    const prices = asArray(market.outcomePrices).map(Number);
    const tokens = asArray(market.clobTokenIds);
    const conditionId = normalizeCondition(market.conditionId);
    const gameStart = parseTime(market.gameStartTime);
    if (!conditionId || !gameStart || tokens.length !== 2 || !isOpenPrice(prices[0])) return [];
    const position = title.toLowerCase().indexOf(name.toLowerCase());
    return [{ name, market, prices, tokens, conditionId, gameStart, position: position < 0 ? 99 : position }];
  });
  if (wins.length !== 2) return null;
  wins.sort((a, b) => a.position - b.position);
  const abbrs = slugAbbreviations(slug);
  const sides = wins.map((win, index) => ({
    conditionId: win.conditionId,
    outcomeIndex: 0,
    tokenId: win.tokens[0],
    negRisk: Boolean(win.market.negRisk),
    ...teamFields(findTeam(roster, win.name, abbrs[index]), win.name, abbrs[index]),
    price: win.prices[0],
  })) as [CandidateSide, CandidateSide];
  return {
    eventSlug: slug,
    sport: league.sport,
    league: league.slug,
    leagueName: league.name,
    title: title || `${wins[0].name} vs. ${wins[1].name}`,
    gameStart: wins[0].gameStart,
    volume: dayVolume(wins[0].market),
    liquidity: Math.min(...wins.map((win) => Number(win.market.liquidityNum ?? 0))),
    spread: Math.max(...wins.map((win) => Number(win.market.spread ?? 0))),
    sides,
  };
}

/** The event's 24-hour volume, falling back to the market's when the event doesn't report it. */
function dayVolume(market: GammaMarket): number {
  return Number(market.events?.[0]?.volume24hr ?? market.volume24hr ?? 0);
}

export type MarketResult = { conditionId: string; winner: number | null; void: boolean };

/**
 * Look up resolved markets. A market counts as resolved once Gamma marks it
 * closed and the prices have snapped to 1/0 (or 0.5/0.5 for a push).
 */
export async function fetchResults(conditionIds: string[]): Promise<Map<string, MarketResult>> {
  const results = new Map<string, MarketResult>();
  const unique = [...new Set(conditionIds)];
  for (let start = 0; start < unique.length; start += 40) {
    const batch = unique.slice(start, start + 40);
    const query = new URLSearchParams({ closed: "true", limit: "100" });
    for (const id of batch) query.append("condition_ids", `0x${id}`);
    const markets = (await getJson(`/markets?${query}`)) as GammaMarket[];
    for (const market of markets) {
      const result = marketResult(market);
      if (result) results.set(result.conditionId, result);
    }
  }
  return results;
}

/** A closed market's outcome, or null while it is still open or unresolved. */
export function marketResult(market: GammaMarket): MarketResult | null {
  const conditionId = normalizeCondition(market.conditionId);
  if (!conditionId || !market.closed) return null;
  const prices = asArray(market.outcomePrices).map(Number);
  if (prices.length !== 2) return null;
  if (prices[0] === 0.5 && prices[1] === 0.5) return { conditionId, winner: null, void: true };
  if (prices[0] === 1 && prices[1] === 0) return { conditionId, winner: 0, void: false };
  if (prices[0] === 0 && prices[1] === 1) return { conditionId, winner: 1, void: false };
  return null;
}

export function sideResult(result: MarketResult, outcomeIndex: number): SideResult {
  if (result.void || result.winner === null) return "void";
  return result.winner === outcomeIndex ? "won" : "lost";
}

/** Current prices for open markets, keyed by condition id. */
export async function fetchPrices(conditionIds: string[]): Promise<Map<string, number[]>> {
  const prices = new Map<string, number[]>();
  const unique = [...new Set(conditionIds)];
  for (let start = 0; start < unique.length; start += 40) {
    const query = new URLSearchParams({ limit: "100" });
    for (const id of unique.slice(start, start + 40)) query.append("condition_ids", `0x${id}`);
    const markets = (await getJson(`/markets?${query}`)) as GammaMarket[];
    for (const market of markets) {
      const conditionId = normalizeCondition(market.conditionId);
      const values = asArray(market.outcomePrices).map(Number);
      if (conditionId && values.length === 2 && values.every(Number.isFinite)) prices.set(conditionId, values);
    }
  }
  return prices;
}

function findTeam(roster: GammaTeam[], label: string, abbr: string | undefined): GammaTeam | null {
  const wanted = label.trim().toLowerCase();
  const byName = roster.find((team) => team.name?.toLowerCase() === wanted);
  if (byName) return byName;
  const byAlias = roster.find((team) => team.alias?.toLowerCase() === wanted);
  if (byAlias) return byAlias;
  if (abbr) {
    const byAbbr = roster.find((team) => team.abbreviation?.toLowerCase() === abbr);
    if (byAbbr) return byAbbr;
  }
  return roster.find((team) => team.name?.toLowerCase().endsWith(` ${wanted}`)) ?? null;
}

function teamFields(team: GammaTeam | null, label: string, abbr: string | undefined) {
  return {
    team: team?.alias || shortName(label),
    teamAbbr: (team?.abbreviation || abbr || label.slice(0, 3)).toUpperCase(),
    teamLogo: team?.logo || null,
    teamColor: team?.color && /^#[0-9a-f]{6}$/i.test(team.color) ? team.color : null,
    teamRecord: team?.record || null,
  };
}

/** "Arsenal FC" → "Arsenal". Keeps names like "Inter Miami CF" readable on a card. */
function shortName(label: string): string {
  return label.replace(/\s+(FC|CF|AFC|SC)$/i, "").trim();
}

/** "nfl-tb-dal-2026-10-09" → ["tb", "dal"] */
function slugAbbreviations(slug: string): string[] {
  return slug.split("-").slice(1, 3);
}

function isTradable(market: GammaMarket): boolean {
  if ((market.sportsMarketType ?? "").toLowerCase() !== "moneyline") return false;
  if (market.closed) return false;
  if (market.acceptingOrders === false) return false;
  return !/spread|total|over\/under|o\/u|both teams|draw/i.test(market.question ?? "");
}

function isOpenPrice(price: number): boolean {
  return Number.isFinite(price) && price > 0.02 && price < 0.98;
}

function normalizeCondition(value: string | undefined): string | null {
  const id = (value ?? "").replace(/^0x/, "").toLowerCase();
  return /^[0-9a-f]{64}$/.test(id) ? id : null;
}

/** Gamma game times look like "2026-10-09 00:15:00+00". */
export function parseTime(value: string | undefined): Date | null {
  if (!value) return null;
  let normalized = value.trim().replace(" ", "T");
  normalized = normalized.replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function getJson(pathname: string): Promise<unknown> {
  const response = await fetch(`${config.gammaUrl}${pathname}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) {
    throw new Error(`gamma ${response.status} for ${pathname}`);
  }
  return response.json();
}

function asArray(value: string | string[] | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
