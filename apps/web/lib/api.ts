import type { ClaimView, HistoryRow, RoundView } from "@dao-bet/shared";

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`request failed ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export function getCurrentRound(): Promise<RoundView | null> {
  return getJson<RoundView | null>("/backend/rounds/current");
}

export function getHistory(): Promise<HistoryRow[]> {
  return getJson<HistoryRow[]>("/backend/rounds/history");
}

export function getClaim(wallet?: string): Promise<ClaimView> {
  const query = wallet ? `?wallet=${wallet}` : "";
  return getJson<ClaimView>(`/backend/claim${query}`);
}

export function getVoteProof(wallet: string, roundId: number): Promise<{
  weight: string;
  proof: number[][];
}> {
  return getJson(`/backend/proof?wallet=${wallet}&roundId=${roundId}`);
}

export function lamportsToSol(lamports: string): string {
  const value = Number(lamports) / 1_000_000_000;
  return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

export function usdcUnits(amount: string): string {
  const value = Number(amount) / 1_000_000;
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
