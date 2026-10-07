import type { SportCategory } from "./sports";

export type ProposalView = {
  index: number;
  sport: SportCategory;
  conditionId: string;
  question: string;
  eventSlug: string;
  matchup: string;
  outcomeLabel: string;
  outcomeIndex: number;
  yesPrice: number;
  noPrice: number;
  votes: string;
  polymarketUrl: string;
};

export type RoundView = {
  roundId: number;
  status: "open" | "executed" | "settled_win" | "settled_loss" | "cancelled";
  startTs: string;
  endTs: string;
  treasuryLamports: string;
  dailyFeeLamports: string;
  stakeLamports: string;
  proposals: ProposalView[];
};

export type HistoryRow = {
  roundId: number;
  sport: SportCategory;
  matchup: string;
  outcomeLabel: string;
  result: "win" | "loss" | "cancelled";
  stakeLamports: string;
  payoutUsdc: string;
  polymarketUrl: string;
};

export type ClaimView = {
  wallet: string | null;
  tokenBalance: string | null;
  claimableUsdc: string;
  totalDistributedUsdc: string;
  claims: {
    roundId: number;
    amount: string;
    proof: string[];
  }[];
};
