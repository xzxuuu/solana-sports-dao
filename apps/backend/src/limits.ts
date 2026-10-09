import type { Context, Next } from "hono";
import { createHash, timingSafeEqual } from "node:crypto";
import { isPracticeVoter, isVoterId } from "./cards";
import { config } from "./config";

type Window = { start: number; count: number };

export const TOO_FAST = "Easy there. Try again in a few seconds.";

/**
 * Fixed-window counter, in memory. Each hit on `key` either passes (null) or
 * comes back as the seconds to wait. Call it only for requests that should
 * spend the allowance, so a caller can charge after it has checked something.
 */
export function windowLimit(options: { windowMs: number; max: number }) {
  const windows = new Map<string, Window>();
  return (key: string): number | null => {
    const now = Date.now();
    const current = windows.get(key);
    const window = current && now - current.start < options.windowMs ? current : { start: now, count: 0 };
    window.count += 1;
    windows.set(key, window);
    if (windows.size > 10_000) {
      for (const [entry, value] of windows) if (now - value.start >= options.windowMs) windows.delete(entry);
    }
    if (window.count <= options.max) return null;
    return Math.ceil((window.start + options.windowMs - now) / 1000);
  };
}

/** Middleware over `windowLimit`. A key of null means the request isn't counted. */
export function rateLimit(options: { windowMs: number; max: number; key: (c: Context) => Promise<string | null> | string | null }) {
  const hit = windowLimit(options);
  return async (c: Context, next: Next) => {
    const key = await options.key(c);
    const wait = key === null ? null : hit(key);
    if (wait === null) return next();
    c.header("Retry-After", String(wait));
    return c.json({ error: TOO_FAST }, 429);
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
  // Behind the web app's proxy, the visitor's address comes in its own header, but only when the proxy proves it holds the secret.
  const visitor = c.req.header("x-lockroom-visitor");
  if (visitor && proxyAuthorized(c.req.header("x-lockroom-proxy"))) return visitor;
  const entries = (c.req.header("x-forwarded-for") ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  const forwarded = entries.at(-1);
  if (forwarded) return forwarded;
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? "local";
}

/** Constant-time check of the proxy secret, so the comparison doesn't leak how much of it matched. */
function proxyAuthorized(presented: string | undefined): boolean {
  if (!config.proxySecret || !presented) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(presented), digest(config.proxySecret));
}

async function bodyVoter(c: Context): Promise<string | null> {
  const body = (await c.req.json().catch(() => null)) as { voter?: unknown } | null;
  return typeof body?.voter === "string" ? body.voter : null;
}

/**
 * Before a JSON write's signature is checked. A wallet's writes are not counted
 * here at all: anyone can name a wallet, so its budget is charged only once the
 * signature verifies. Everything else (practice ids, junk) shares the address
 * bucket, so it can't flood the server.
 */
export async function unverifiedKey(c: Context): Promise<string | null> {
  const voter = await bodyVoter(c);
  if (voter !== null && isVoterId(voter) && !isPracticeVoter(voter)) return null;
  return `addr:${clientAddress(c)}`;
}

/** A practice id is a bearer secret, so its own allowance follows the id, not the address. */
export async function practiceKey(c: Context): Promise<string | null> {
  const voter = await bodyVoter(c);
  return voter !== null && isPracticeVoter(voter) ? `voter:${voter.slice(0, 100)}` : null;
}
