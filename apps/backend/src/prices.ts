import { config } from "./config";

let cached: { at: number; usd: number } | null = null;

/** SOL in USD, cached for five minutes. Falls back to the last good price, then to config. */
export async function solUsd(): Promise<number> {
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.usd;
  try {
    const response = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
      { signal: AbortSignal.timeout(6_000) },
    );
    if (!response.ok) throw new Error(`price ${response.status}`);
    const body = (await response.json()) as { solana?: { usd?: number } };
    const usd = Number(body.solana?.usd);
    if (!Number.isFinite(usd) || usd <= 0) throw new Error("price missing");
    cached = { at: Date.now(), usd };
    return usd;
  } catch (error) {
    console.warn("SOL price unavailable, using fallback", error instanceof Error ? error.message : error);
    return cached?.usd ?? config.fallbackSolUsd;
  }
}

/** Lamports → USDC base units (6 decimals) at `usd` per SOL. */
export function lamportsToUsdc(lamports: bigint, usd: number): bigint {
  const microUsdPerSol = BigInt(Math.round(usd * 1_000_000));
  return (lamports * microUsdPerSol) / 1_000_000_000n;
}
