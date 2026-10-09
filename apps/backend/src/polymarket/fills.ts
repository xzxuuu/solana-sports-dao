import { config } from "../config";

const DATA_API = "https://data-api.polymarket.com";

/**
 * How many buys the keeper's wallet has filled on one outcome, from Polymarket's
 * public trades feed. The feed shows a match within seconds, well before the
 * shares settle on chain. Null when the feed can't be read, so the caller
 * waits rather than guessing.
 */
export async function ownFills(conditionId: string, tokenId: string): Promise<number | null> {
  if (!config.polygonWallet) return null;
  const url = `${DATA_API}/trades?user=${config.polygonWallet}&market=0x${conditionId.replace(/^0x/, "")}&limit=500`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const trades = (await response.json()) as unknown;
    if (!Array.isArray(trades)) return null;
    return trades.filter((trade: { side?: string; asset?: string }) => trade.side === "BUY" && trade.asset === tokenId).length;
  } catch {
    return null;
  }
}
