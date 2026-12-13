/**
 * Starport MCP — per-IP rate limiter.
 *
 * Keys on the client IP (never on wallet addresses — addresses are not used as
 * keys, not logged, and not persisted anywhere). Fixed-window counter: 30
 * requests per 60s per IP, which is generous for a read-only connector.
 *
 * NOTE (serverless): Vercel functions are stateless and may run on many
 * instances, so this in-memory limiter is per-instance and best-effort. For a
 * hard multi-instance limit, back this with Vercel KV / Upstash or an Edge
 * middleware rule. The code below is correct within a warm instance and stops
 * naive hammering; it is not a substitute for a shared store at scale.
 */

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;

const hits = new Map<string, { windowStart: number; count: number }>();

/** Extract a best-effort client IP from a Node request. */
export function clientIp(req: { socket?: { remoteAddress?: string }; headers?: Record<string, string | string[] | undefined> }): string {
  const fwd = req.headers?.["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",")[0].trim();
  return req.socket?.remoteAddress ?? "unknown";
}

/** Returns true if the IP is allowed to proceed, false if rate-limited. */
export function allow(ip: string): boolean {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.windowStart >= WINDOW_MS) {
    hits.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}

/** Opportunistically prune stale entries so the map never grows unbounded. */
export function prune(): void {
  const now = Date.now();
  for (const [ip, entry] of hits) {
    if (now - entry.windowStart >= WINDOW_MS) hits.delete(ip);
  }
}
