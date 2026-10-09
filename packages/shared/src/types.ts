import type { SportCategory } from "./sports";

/** A game the crowd puts under 15% never gets a ticket. */
export const CONVICTION_FLOOR = 15;
/** The day's stake is split across at most this many lines. */
export const MAX_FILLED_LINES = 3;
/** Games on the board when a day opens. More join during the day as they reach the betting minimum. */
export const OPENING_GAMES = 8;
/** The most games a paper day's board holds, once games have joined through the day. */
export const BOARD_GAMES = 16;
/**
 * The on-chain program's limit on a round's games (it holds twice this many proposals). Live rounds stay within it
 * until the program is changed. Paper rounds are held to BOARD_GAMES instead.
 */
export const MAX_GAMES = 8;
export const MAX_PROPOSALS = MAX_GAMES * 2;
/** Room percentages stay hidden until this many people have picked, so one card can't be read off the room. */
export const ROOM_OPENS_AT_PICKERS = 3;

export type SideResult = "won" | "lost" | "void";

/**
 * One side of one game. A proposal is what a ballot puts points on and what
 * the treasury can buy: a single outcome token on a single Polymarket market.
 */
export type ProposalView = {
  index: number;
  /** Shared by both sides of the same matchup. The book never backs both. */
  game: number;
  sport: SportCategory;
  league: string;
  leagueName: string;
  conditionId: string;
  outcomeIndex: number;
  team: string;
  teamAbbr: string;
  teamLogo: string | null;
  teamColor: string | null;
  teamRecord: string | null;
  opponent: string;
  title: string;
  gameStart: string;
  /** Market's implied chance this side wins, 0..1. Frozen when the form closes. */
  price: number;
  /** The price when the side went on the slate. */
  openPrice: number;
  /** Dollars traded on the game in the last 24 hours. */
  volume: number;
  /** When the game joined the slate. */
  addedAt: string;
  /** Average share of everyone's 100 points, 0..100. */
  crowd: number;
  result: SideResult | null;
  polymarketUrl: string;
};

export type GameView = {
  game: number;
  sport: SportCategory;
  league: string;
  leagueName: string;
  title: string;
  gameStart: string;
  polymarketUrl: string;
  /** Dollars traded on the game in the last 24 hours. */
  volume: number;
  /** When the game joined the slate. */
  addedAt: string;
  sides: [ProposalView, ProposalView];
};

export function groupGames(proposals: ProposalView[]): GameView[] {
  const byGame = new Map<number, ProposalView[]>();
  for (const proposal of proposals) {
    const list = byGame.get(proposal.game) ?? [];
    list.push(proposal);
    byGame.set(proposal.game, list);
  }
  const games: GameView[] = [];
  for (const [game, sides] of byGame) {
    if (sides.length !== 2) continue;
    sides.sort((a, b) => a.index - b.index);
    const [first] = sides;
    games.push({
      game,
      sport: first.sport,
      league: first.league,
      leagueName: first.leagueName,
      title: first.title,
      gameStart: first.gameStart,
      polymarketUrl: first.polymarketUrl,
      volume: first.volume ?? 0,
      addedAt: first.addedAt,
      sides: [sides[0], sides[1]],
    });
  }
  return games.sort((a, b) => a.gameStart.localeCompare(b.gameStart) || a.game - b.game);
}

export type BookLine = {
  index: number;
  game: number;
  crowd: number;
  /** Fraction of the day's stake, 0..1. Lines sum to 1. */
  stakeShare: number;
};

/**
 * The group's bet, from the crowd's average confidence:
 *
 * 1. Per game, keep only the side the crowd leans to. A dead-even game is skipped.
 * 2. Drop anything under the 15% floor.
 * 3. Keep the strongest three (ties go to the lower index).
 * 4. Split the stake in proportion to what is left.
 *
 * `execute_book` in the Anchor program applies the same rule to vote weights.
 */
export function buildBook(proposals: { index: number; game: number; crowd: number }[]): BookLine[] {
  type Line = { index: number; game: number; crowd: number };
  const byGame = new Map<number, Line[]>();
  for (const proposal of proposals) {
    const crowd = Number.isFinite(proposal.crowd) ? proposal.crowd : 0;
    const sides = byGame.get(proposal.game) ?? [];
    sides.push({ index: proposal.index, game: proposal.game, crowd });
    byGame.set(proposal.game, sides);
  }
  const leaders: Line[] = [];
  for (const sides of byGame.values()) {
    const top = Math.max(...sides.map((side) => side.crowd));
    const atTop = sides.filter((side) => side.crowd === top);
    if (atTop.length === 1) leaders.push(atTop[0]);
  }
  const ranked = leaders
    .filter((line) => line.crowd >= CONVICTION_FLOOR)
    .sort((a, b) => b.crowd - a.crowd || a.index - b.index)
    .slice(0, MAX_FILLED_LINES);
  const total = ranked.reduce((sum, line) => sum + line.crowd, 0);
  if (total <= 0) return [];
  return ranked.map((line) => ({ ...line, stakeShare: line.crowd / total }));
}

export type RoundStatus = "open" | "executed" | "settled" | "cancelled";
export type BetStatus = "pending" | "won" | "lost" | "void" | "skipped";

export type BetView = {
  index: number;
  crowd: number;
  stakeShare: number;
  stakeLamports: string;
  /** USDC base units (6 decimals) the stake was worth when it was placed. */
  stakeUsdc: string;
  /** The lock price until the line is bought, then the price it was bought at. */
  entryPrice: number;
  /** Bought on the market. Lines are bought shortly before their own game, not at the lock. */
  filled: boolean;
  status: BetStatus;
  payoutUsdc: string;
};

export type RoundView = {
  roundId: number;
  status: RoundStatus;
  startTs: string;
  endTs: string;
  voters: number;
  /** Whether the room's percentages are shown. Open rounds show them once enough people have picked; closed ones always do. */
  roomShown: boolean;
  /** Sum of every card's weight: snapshot balances once live, one per browser in practice. */
  crowdWeight: number;
  /** SHA-256 of the secret seed behind the day's random balance checks. Empty in practice season. */
  sampleCommit: string;
  /** The server's clock when this was sent, so the board can lock picks on server time, not the device's. */
  serverTime: string;
  treasuryLamports: string;
  dailyFeeLamports: string;
  /** SOL price used to value the stake. */
  solUsd: number;
  stakeLamports: string;
  stakeUsdc: string;
  payoutUsdc: string;
  /** Earlier days' treasury share riding on this bet: pending while open, then what was picked up. */
  carryUsdc: string;
  proposals: ProposalView[];
  bets: BetView[];
};

export type Allocations = Record<string, number>;

export type BallotView = {
  voter: string;
  name: string;
  /** null while the day is open and this wallet hasn't proven it's the one asking. */
  allocations: Allocations | null;
  savedAt: string | null;
  /** What this voter's card weighs today: snapshot balance (base units) for wallets, "1" in practice. */
  weight: string;
};

export type LeaderRow = {
  rank: number;
  name: string;
  /** Points won or lost if each pick had been bet at the closing price. */
  score: number;
  rounds: number;
  /** Picks that won, out of picks that resolved. */
  hits: number;
  picks: number;
  isYou: boolean;
};

export type MyPick = {
  index: number;
  team: string;
  teamAbbr: string;
  teamLogo: string | null;
  teamColor: string | null;
  opponent: string;
  gameStart: string;
  percent: number;
  result: SideResult | null;
  /** The side's price: live while the form is open, frozen at the lock. */
  price: number;
};

export type MyRound = {
  roundId: number;
  status: RoundStatus;
  endTs: string;
  score: number | null;
  /** null while the day is open and the caller hasn't proven it's this wallet. */
  picks: MyPick[] | null;
};

export type MeView = {
  name: string;
  score: number;
  rank: number | null;
  /** Settled and locked days. Today's card is only listed for a wallet that signed a read. */
  rounds: MyRound[];
  /**
   * True when today's card exists but isn't shown to this request. It's the same for every wallet
   * and every request that can't read, so it says nothing about whether this wallet picked.
   */
  openDayHidden: boolean;
};

export type StatsView = {
  rounds: number;
  linesWon: number;
  linesLost: number;
  stakedUsdc: string;
  paidUsdc: string;
  pickers: number;
};

/** One executed day, as the treasury saw it. Amounts are USDC base units. */
export type TreasuryDay = {
  roundId: number;
  endTs: string;
  status: RoundStatus;
  stakeUsdc: string;
  /** What the day's lines paid back. Zero until every line is graded. */
  returnedUsdc: string;
  lines: number;
  won: number;
  lost: number;
  void: number;
  /** Lines that sat out because the market turned on them after the lock. */
  skipped: number;
  pending: number;
};

export type TreasuryView = {
  /** Treasury balance when today's round opened. */
  treasuryLamports: string;
  /** What today's close will bet from fees... */
  dailyFeeLamports: string;
  /** ...plus earlier days' treasury share riding along (USDC base units). */
  carryUsdc: string;
  solUsd: number;
  days: TreasuryDay[];
  totals: {
    stakedUsdc: string;
    returnedUsdc: string;
    /** Paid out to every holder by weight: 90% of winnings. */
    toHoldersUsdc: string;
    /** Sent back to the treasury for later days: 10% of winnings, plus pushes and lines that sat out. */
    toTreasuryUsdc: string;
    linesWon: number;
    linesLost: number;
    winningDays: number;
    gradedDays: number;
    /** Average payout multiple on winning lines (1 / entry price). */
    avgWinMultiple: number;
  };
  sports: { sport: SportCategory; stakedUsdc: string; returnedUsdc: string; won: number; lost: number }[];
};

export type ClaimView = {
  wallet: string | null;
  claimableUsdc: string;
  totalDistributedUsdc: string;
  claims: {
    roundId: number;
    amount: string;
    proof: string[];
  }[];
};

/** Score of one pick, in points: what `percent` points would have returned at `price`. */
/**
 * The odds a pick is scored at. The slate only takes prices between 2 and 98 cents, so a
 * stored price outside that band is clamped: a near-zero price can't make one pick worth thousands.
 */
export function pickScore(percent: number, price: number, result: SideResult | null): number {
  if (result === "won") return percent * (1 / Math.min(0.98, Math.max(0.02, price)) - 1);
  if (result === "lost") return -percent;
  return 0;
}

/** How one game's line has moved: each side's price over time (unix seconds, 0..1). */
/** One filed card on a locked day, with its signature so anyone can check it. */
export type CardView = {
  voter: string;
  name: string;
  weight: string;
  allocations: Allocations;
  signedAt: string;
  message: string | null;
  signature: string | null;
};

export type CardsView = {
  roundId: number;
  cardsRoot: string;
  cards: CardView[];
};

export type LineHistoryView = {
  game: number;
  sides: { index: number; team: string; teamColor: string | null; points: { t: number; p: number }[] }[];
  /** Dollars traded on the game per hour (unix seconds at the hour's start), over the last week. */
  volume: { t: number; usd: number }[];
};
