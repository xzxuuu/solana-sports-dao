export const SPORT_CATEGORIES = ["nfl", "mlb", "nba", "soccer"] as const;

export type SportCategory = (typeof SPORT_CATEGORIES)[number];

export const SPORT_LABELS: Record<SportCategory, string> = {
  nfl: "NFL",
  mlb: "MLB",
  nba: "NBA",
  soccer: "Soccer",
};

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

export function categorizeSport(slug: string): SportCategory | null {
  const key = slug.trim().toLowerCase();
  if (key === "nfl") return "nfl";
  if (key === "nba") return "nba";
  if (key === "mlb") return "mlb";
  if (SOCCER_SLUGS.has(key)) return "soccer";
  return null;
}

export function isSportCategory(value: string): value is SportCategory {
  return (SPORT_CATEGORIES as readonly string[]).includes(value);
}
