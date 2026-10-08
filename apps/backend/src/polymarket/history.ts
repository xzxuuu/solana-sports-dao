import { config } from "../config";

const TTL = 5 * 60 * 1000;
const cache = new Map<string, { at: number; points: { t: number; p: number }[] }>();

/** A week of hourly prices for one outcome token, from Polymarket's CLOB. Cached for five minutes. */
export async function priceHistory(tokenId: string): Promise<{ t: number; p: number }[]> {
  const hit = cache.get(tokenId);
  if (hit && Date.now() - hit.at < TTL) return hit.points;
  const url = `${config.clobUrl}/prices-history?market=${encodeURIComponent(tokenId)}&interval=1w&fidelity=60`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`price history ${response.status}`);
  const body = (await response.json()) as { history?: { t?: number; p?: number }[] };
  const points = (body.history ?? []).filter((point): point is { t: number; p: number } => Number.isFinite(point.t) && Number.isFinite(point.p));
  cache.set(tokenId, { at: Date.now(), points });
  return points;
}
