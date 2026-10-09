import type { NextRequest } from "next/server";
import { backendTarget } from "../../../lib/proxy";

/**
 * The API proxy. It used to be a rewrite, which can't say who the visitor is.
 * Here the visitor's address goes along with a secret only this app and the
 * backend share, so the backend can rate-limit each visitor on their own.
 */
export const dynamic = "force-dynamic";

const BACKEND = process.env.BACKEND_URL ?? "http://127.0.0.1:8787";

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await context.params;
  const target = backendTarget(BACKEND, path, request.nextUrl.search);
  if (!target) return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: { "content-type": "application/json" } });

  const headers = new Headers({ accept: request.headers.get("accept") ?? "application/json" });
  const type = request.headers.get("content-type");
  if (type) headers.set("content-type", type);
  // A wallet's read proof, sent in headers so it never sits in a URL.
  for (const name of ["x-lockroom-read-at", "x-lockroom-read-signature", "x-lockroom-read-site"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const secret = process.env.PROXY_SECRET;
  if (secret) {
    headers.set("x-lockroom-proxy", secret);
    headers.set("x-lockroom-visitor", visitorAddress(request));
  }

  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.text();
  const upstream = await fetch(target, { method: request.method, headers, body, cache: "no-store" });

  const reply = new Headers({ "cache-control": "no-store" });
  const contentType = upstream.headers.get("content-type");
  if (contentType) reply.set("content-type", contentType);
  const retryAfter = upstream.headers.get("retry-after");
  if (retryAfter) reply.set("retry-after", retryAfter);
  return new Response(upstream.body, { status: upstream.status, headers: reply });
}

/** The platform's edge appends the visitor's real address, so it's the last X-Forwarded-For entry. */
function visitorAddress(request: NextRequest): string {
  const entries = (request.headers.get("x-forwarded-for") ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  return entries.at(-1) ?? "local";
}

export { proxy as GET, proxy as POST };
