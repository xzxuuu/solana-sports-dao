import { config } from "./config";

const FRESH_MS = 5 * 60 * 1000;
let cached: { at: number; usd: number } | null = null;

/** One fetch of SOL in USD. Throws when the feed can't be read, so callers decide what a missing price means. */
async function fetchSolUsd(): Promise<number> {
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.usd;
  const response = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd", {
    signal: AbortSignal.timeout(6_000),
  });
  if (!response.ok) throw new Error(`price ${response.status}`);
  const body = (await response.json()) as { solana?: { usd?: number } };
  const usd = Number(body.solana?.usd);
  if (!Number.isFinite(usd) || usd <= 0) throw new Error("price missing");
  cached = { at: Date.now(), usd };
  return usd;
}

/**
 * SOL in USD for display and paper mode, cached for five minutes. Falls back to
 * the last good price, then to config, so a page always has a number.
 */
export async function solUsd(): Promise<number> {
  try {
    return await fetchSolUsd();
  } catch (error) {
    console.warn("SOL price unavailable, using fallback", error instanceof Error ? error.message : error);
    return cached?.usd ?? config.fallbackSolUsd;
  }
}

/**
 * The price the live close sizes real money with. No fallback: a day sized off
 * a stale or made-up price is worse than one that waits a minute for the feed.
 */
export async function currentSolUsd(): Promise<number> {
  return fetchSolUsd();
}

/** Lamports → USDC base units (6 decimals) at `usd` per SOL. */
export function lamportsToUsdc(lamports: bigint, usd: number): bigint {
  const microUsdPerSol = BigInt(Math.round(usd * 1_000_000));
  return (lamports * microUsdPerSol) / 1_000_000_000n;
}
