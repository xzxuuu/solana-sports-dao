import { SPORT_TAGS } from "./sportTable";

/** The board's categories. Every Polymarket league falls into one of them; anything not recognised is "other". */
export const SPORT_CATEGORIES = ["nfl", "mlb", "nba", "nhl", "soccer", "college", "esports", "tennis", "fights", "cricket", "other"] as const;

export type SportCategory = (typeof SPORT_CATEGORIES)[number];

/** What each category is called on the board. Basketball, baseball, and hockey cover their leagues worldwide. */
export const SPORT_LABELS: Record<SportCategory, string> = {
  nfl: "American football",
  mlb: "Baseball",
  nba: "Basketball",
  nhl: "Hockey",
  soccer: "Soccer",
  college: "College",
  esports: "Esports",
  tennis: "Tennis",
  fights: "Fights",
  cricket: "Cricket",
  other: "Other",
};

const COLLEGE = new Set(["cfb", "cbb", "ncaab", "cwbb", "ncaabaseball", "ncaalax", "ncaawlax"]);
const NFL = new Set(["nfl", "cfl", "ufl"]);
const NBA = new Set(["nba", "wnba", "nbasl", "euroleague"]);
const MLB = new Set(["mlb", "wbc"]);
const NHL = new Set(["nhl"]);
const SOCCER = new Set(["acn"]);
const FIGHTS = new Set(["boxing", "ufc", "zuffa", "powerslap"]);

/** Polymarket category tags, by the board category they point to. */
const TAGS: Record<string, string[]> = {
  nba: ["28", "102669"],
  mlb: ["678"],
  nhl: ["100088"],
  esports: ["64"],
  tennis: ["864"],
  fights: ["279", "683", "103213", "104084"],
  cricket: ["517"],
  soccer: ["100350"],
};

/**
 * The board category for a league, from its slug and its Polymarket tags. Named leagues win; then the tags, in
 * order, so a league Polymarket adds later still lands in the right place.
 */
export function categoryFor(slug: string, tags: readonly string[]): SportCategory {
  const key = slug.trim().toLowerCase();
  const tagged = (category: string) => tags.some((tag) => TAGS[category]?.includes(tag));
  if (COLLEGE.has(key) || key.startsWith("ncaa")) return "college";
  if (NFL.has(key)) return "nfl";
  if (NBA.has(key) || tagged("nba")) return "nba";
  if (MLB.has(key) || tagged("mlb")) return "mlb";
  if (NHL.has(key) || tagged("nhl")) return "nhl";
  if (tagged("esports")) return "esports";
  if (tagged("tennis")) return "tennis";
  if (FIGHTS.has(key) || tagged("fights")) return "fights";
  if (tagged("cricket")) return "cricket";
  if (SOCCER.has(key) || tagged("soccer")) return "soccer";
  return "other";
}

/** Which board category a league slug belongs to, from the snapshot of Polymarket's tags. */
export function categorizeSport(slug: string): SportCategory {
  return categoryFor(slug, SPORT_TAGS[slug.trim().toLowerCase()] ?? []);
}

export function isSportCategory(value: string): value is SportCategory {
  return (SPORT_CATEGORIES as readonly string[]).includes(value);
}
