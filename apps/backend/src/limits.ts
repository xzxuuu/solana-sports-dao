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
 * The client's address. Next's rewrite proxy doesn't add X-Forwarded-For, so
 * behind it every visitor shares one address unless a load balancer in front
 * sets the header. Use this only for a loose backstop limit.
 */
export function clientAddress(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? "local";
}

/** The voter id in a JSON write body, so one browser can't flood the API. */
export async function voterKey(c: Context): Promise<string> {
  const body = (await c.req.json().catch(() => null)) as { voter?: unknown } | null;
  return typeof body?.voter === "string" ? `voter:${body.voter.slice(0, 100)}` : `addr:${clientAddress(c)}`;
}
