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

const DATA_API = "https://data-api.polymarket.com";
const PAGE = 500;
const volumeCache = new Map<string, { at: number; buckets: { t: number; usd: number }[] }>();

/**
 * Dollars traded per hour on a set of markets over the last week, from
 * Polymarket's public trades feed (taker side only, so each fill counts once).
 */
export async function hourlyVolume(conditionIds: string[]): Promise<{ t: number; usd: number }[]> {
  const key = [...conditionIds].sort().join(",");
  const hit = volumeCache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.buckets;
  const since = Date.now() / 1000 - 7 * 86_400;
  const buckets = new Map<number, number>();
  for (const id of conditionIds) {
    for (let page = 0; page < 10; page += 1) {
      const url = `${DATA_API}/trades?market=0x${id.replace(/^0x/, "")}&limit=${PAGE}&offset=${page * PAGE}&takerOnly=true`;
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`trades ${response.status}`);
      const trades = (await response.json()) as { size?: number; price?: number; timestamp?: number }[];
      for (const trade of trades) {
        if (!trade.timestamp || trade.timestamp < since || !trade.size || !trade.price) continue;
        const hour = Math.floor(trade.timestamp / 3600) * 3600;
        buckets.set(hour, (buckets.get(hour) ?? 0) + trade.size * trade.price);
      }
      const oldest = trades.at(-1)?.timestamp ?? 0;
      if (trades.length < PAGE || oldest < since) break;
    }
  }
  const result = [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([t, usd]) => ({ t, usd: Math.round(usd * 100) / 100 }));
  volumeCache.set(key, { at: Date.now(), buckets: result });
  return result;
}
