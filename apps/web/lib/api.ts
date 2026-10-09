import type {
  Allocations,
  BallotView,
  CardsView,
  ClaimView,
  LeaderRow,
  LineHistoryView,
  MeView,
  RoundView,
  StatsView,
  TreasuryView,
} from "@dao-bet/shared";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/backend${path}`, { cache: "no-store", ...init });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) {
    throw new Error(body?.error ?? "The server didn't answer. Is the backend running?");
  }
  return body as T;
}

function post<T>(path: string, payload: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

const q = encodeURIComponent;

/** A wallet's signed read of its own open picks, valid for a day, and the site it was signed on. */
export type ReadAuth = { signedAt: string; signature: string; site: string };

function withRead(voter: string, auth?: ReadAuth): string {
  return new URLSearchParams({ voter, ...(auth ?? {}) }).toString();
}

export const api = {
  currentRound: () => request<RoundView | null>("/rounds/current"),
  rounds: (limit = 14) => request<RoundView[]>(`/rounds?limit=${limit}`),
  ballot: (voter: string, auth?: ReadAuth) => request<BallotView>(`/ballot?${withRead(voter, auth)}`),
  /** Wallet voters pass the signature over `ballotMessage`; practice voters pass nothing. */
  saveBallot: (voter: string, allocations: Allocations, signed?: Signed) => post<RoundView>("/ballot", { voter, allocations, ...signed }),
  rename: (voter: string, name: string, signed?: Signed) => post<{ name: string }>("/voter/name", { voter, name, ...signed }),
  leaderboard: (voter: string) => request<{ rows: LeaderRow[]; you: LeaderRow | null }>(`/leaderboard?voter=${q(voter)}`),
  me: (voter: string, auth?: ReadAuth) => request<MeView>(`/me?${withRead(voter, auth)}`),
  stats: () => request<StatsView>("/stats"),
  treasury: () => request<TreasuryView>("/treasury"),
  history: (roundId: number, game: number) => request<LineHistoryView>(`/rounds/${roundId}/games/${game}/history`),
  /** Every card filed for a locked day. The server refuses this while the day is still open. */
  cards: (roundId: number) => request<CardsView>(`/rounds/${roundId}/cards`),
  claim: (wallet?: string) => request<ClaimView>(`/claim${wallet ? `?wallet=${q(wallet)}` : ""}`),
};

export type Signed = { signedAt: string; signature: string };
