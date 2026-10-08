export const SPORT_CATEGORIES = ["nfl", "mlb", "nba", "nhl", "soccer", "college", "esports", "other"] as const;

export type SportCategory = (typeof SPORT_CATEGORIES)[number];

export const SPORT_LABELS: Record<SportCategory, string> = {
  nfl: "NFL",
  mlb: "MLB",
  nba: "NBA",
  nhl: "NHL",
  soccer: "Soccer",
  college: "College",
  esports: "Esports",
  other: "Other",
};

const COLLEGE_SLUGS = new Set(["cfb", "cbb", "ncaab", "cwbb", "ncaabaseball", "ncaalax", "ncaawlax"]);
const ESPORTS_SLUGS = new Set(["cs2", "lol", "lol-wild-rift", "val", "dota2", "r6siege", "mlbb", "codmw", "ow", "owq", "pubg", "rl", "rlchallenge", "sc2"]);

/** Polymarket `/sports` slugs that roll up into the Soccer tab. */
const SOCCER_SLUGS = new Set([
  "epl",
  "ucl",
  "uel",
  "uwcl",
  "lal",
  "es2",
  "mls",
  "sea",
  "bun",
  "bl2",
  "fl1",
  "fr2",
  "ere",
  "por",
  "mex",
  "bra",
  "bra2",
  "arg",
  "cwc",
  "fifwc",
  "efa",
  "cdr",
  "lib",
  "sud",
  "scop",
  "den",
  "srb",
  "chi1",
  "aut",
  "ukr1",
  "rus",
  "cze1",
  "soccer",
]);

/** Which board category a Polymarket league slug belongs to. Anything unlisted is "other". */
export function categorizeSport(slug: string): SportCategory {
  const key = slug.trim().toLowerCase();
  if (key === "nfl") return "nfl";
  if (key === "nba") return "nba";
  if (key === "mlb") return "mlb";
  if (key === "nhl") return "nhl";
  if (SOCCER_SLUGS.has(key)) return "soccer";
  if (COLLEGE_SLUGS.has(key)) return "college";
  if (ESPORTS_SLUGS.has(key)) return "esports";
  return "other";
}

export function isSportCategory(value: string): value is SportCategory {
  return (SPORT_CATEGORIES as readonly string[]).includes(value);
}
