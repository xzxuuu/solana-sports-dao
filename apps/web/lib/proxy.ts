/** The API's own first path segments. Anything else is not forwarded. */
export const API_ROUTES = new Set(["health", "rounds", "ballot", "voter", "leaderboard", "me", "stats", "treasury", "claim"]);

/**
 * The backend URL for a proxied path, or null when the request isn't one of the
 * API's routes. No segment may hold a slash, a backslash, or a dot segment, so an
 * encoded slash can't turn the path into another host.
 */
export function backendTarget(base: string, path: string[], search: string): URL | null {
  if (path.length === 0 || !API_ROUTES.has(path[0])) return null;
  if (path.some((segment) => segment === "" || segment === "." || segment === ".." || /[/\\]/.test(segment))) return null;
  const target = new URL(base);
  target.pathname = `${target.pathname.replace(/\/+$/, "")}/${path.map(encodeURIComponent).join("/")}`;
  target.search = search;
  return target;
}
