/**
 * Real team logos. Polymarket's team list only has placeholder tiles (the
 * abbreviation on a colored square) for most leagues, so logos come from
 * ESPN's public team directory, matched by name. Anything that doesn't match
 * keeps what it had.
 */

const ESPN = "https://site.api.espn.com/apis/site/v2/sports";

/** Our league slugs to ESPN's sport/league paths. */
const ESPN_LEAGUES: Record<string, string> = {
  nfl: "football/nfl",
  mlb: "baseball/mlb",
  nba: "basketball/nba",
  nhl: "hockey/nhl",
  wnba: "basketball/wnba",
  cfb: "football/college-football",
  cbb: "basketball/mens-college-basketball",
  epl: "soccer/eng.1",
  ucl: "soccer/uefa.champions",
  lal: "soccer/esp.1",
  mls: "soccer/usa.1",
};

type EspnTeam = {
  abbreviation?: string;
  displayName?: string;
  shortDisplayName?: string;
  name?: string;
  nickname?: string;
  location?: string;
  color?: string;
  logos?: { href?: string; rel?: string[] }[];
};

export type LogoTeam = { names: string[]; abbr: string; logo: string; color: string | null };

const DAY = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; teams: LogoTeam[] }>();

/** "Atlético Madrid FC" → "atletico madrid". */
export function normalizeTeamName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(fc|cf|afc|sc|cd|ac|club|de)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reduce ESPN's directory to what matching needs. Prefers the logo drawn for dark backgrounds. */
export function parseEspnTeams(body: unknown): LogoTeam[] {
  const entries = (body as { sports?: { leagues?: { teams?: { team?: EspnTeam }[] }[] }[] })?.sports?.[0]?.leagues?.[0]?.teams ?? [];
  return entries.flatMap(({ team }) => {
    if (!team?.logos?.length) return [];
    const dark = team.logos.find((logo) => logo.rel?.includes("dark") && logo.href);
    const logo = dark?.href ?? team.logos.find((item) => item.href)?.href;
    if (!logo) return [];
    const names = [
      team.displayName,
      team.shortDisplayName,
      team.name,
      team.nickname,
      team.location && team.name ? `${team.location} ${team.name}` : undefined,
    ]
      .filter((name): name is string => Boolean(name))
      .map(normalizeTeamName)
      .filter(Boolean);
    const color = team.color && /^[0-9a-f]{6}$/i.test(team.color) ? `#${team.color}` : null;
    return [{ names: [...new Set(names)], abbr: (team.abbreviation ?? "").toUpperCase(), logo, color }];
  });
}

/**
 * Find a team by any of the names a market might use for it, then by
 * abbreviation. A loose "contains" match is only taken when it's unambiguous.
 */
export function matchTeam(teams: LogoTeam[], labels: string[], abbr?: string): LogoTeam | null {
  const wanted = labels.map(normalizeTeamName).filter(Boolean);
  for (const name of wanted) {
    const exact = teams.find((team) => team.names.includes(name));
    if (exact) return exact;
  }
  if (abbr) {
    const byAbbr = teams.filter((team) => team.abbr === abbr.toUpperCase());
    if (byAbbr.length === 1) return byAbbr[0];
  }
  for (const name of wanted) {
    if (name.length < 4) continue;
    const loose = teams.filter((team) => team.names.some((candidate) => candidate.includes(name) || name.includes(candidate)));
    if (loose.length === 1) return loose[0];
  }
  return null;
}

async function leagueTeams(league: string): Promise<LogoTeam[]> {
  const path = ESPN_LEAGUES[league];
  if (!path) return [];
  const cached = cache.get(league);
  if (cached && Date.now() - cached.at < DAY) return cached.teams;
  try {
    const response = await fetch(`${ESPN}/${path}/teams?limit=500`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`ESPN teams ${response.status}`);
    const teams = parseEspnTeams(await response.json());
    cache.set(league, { at: Date.now(), teams });
    return teams;
  } catch (error) {
    console.warn(`logos for ${league} unavailable`, error);
    // Try again in an hour rather than on every tick.
    cache.set(league, { at: Date.now() - DAY + 60 * 60 * 1000, teams: cached?.teams ?? [] });
    return cached?.teams ?? [];
  }
}

/** The real logo (and a color, if we have none) for one side of a game. */
export async function teamLogo(
  league: string,
  side: { team: string; teamAbbr: string; teamLogo: string | null; teamColor: string | null },
  labels: string[] = [],
): Promise<{ teamLogo: string | null; teamColor: string | null }> {
  const match = matchTeam(await leagueTeams(league), [...labels, side.team], side.teamAbbr);
  if (!match) return { teamLogo: side.teamLogo, teamColor: side.teamColor };
  return { teamLogo: match.logo, teamColor: side.teamColor ?? match.color };
}

/** Logos still pointing at Polymarket's placeholder tiles. */
export function isPlaceholderLogo(logo: string | null): boolean {
  return !logo || logo.includes("polymarket-upload");
}
