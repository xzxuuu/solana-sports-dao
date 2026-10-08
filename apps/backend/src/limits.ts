import type { Context, Next } from "hono";

type Window = { start: number; count: number };

/** Fixed-window rate limit kept in memory, bucketed by `key`. */
export function rateLimit(options: { windowMs: number; max: number; key: (c: Context) => Promise<string> | string }) {
  const windows = new Map<string, Window>();
  return async (c: Context, next: Next) => {
    const now = Date.now();
    const key = await options.key(c);
    const current = windows.get(key);
    const window = current && now - current.start < options.windowMs ? current : { start: now, count: 0 };
    window.count += 1;
    windows.set(key, window);
    if (windows.size > 10_000) {
      for (const [entry, value] of windows) if (now - value.start >= options.windowMs) windows.delete(entry);
    }
    if (window.count > options.max) {
      c.header("Retry-After", String(Math.ceil((window.start + options.windowMs - now) / 1000)));
      return c.json({ error: "Easy there. Try again in a few seconds." }, 429);
    }
    await next();
  };
}

/**
 * The client's address. The platform's edge appends the address it saw to
 * X-Forwarded-For, so the last entry is the trustworthy one; anything before it
 * came from the client and can be anything. Next's rewrite proxy doesn't add
 * the header, so behind it every visitor shares one address. Use this only for
 * a loose backstop limit.
 */
export function clientAddress(c: Context): string {
  const entries = (c.req.header("x-forwarded-for") ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  const forwarded = entries.at(-1);
  if (forwarded) return forwarded;
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? "local";
}

/**
 * The voter in a JSON write body, paired with the client's address. The voter
 * alone is client-chosen, so keying on it by itself would let anyone spend
 * another wallet's allowance; pairing it with the address keeps that to one
 * client at a time.
 */
export async function voterKey(c: Context): Promise<string> {
  const body = (await c.req.json().catch(() => null)) as { voter?: unknown } | null;
  const address = clientAddress(c);
  return typeof body?.voter === "string" ? `voter:${body.voter.slice(0, 100)}@${address}` : `addr:${address}`;
}
