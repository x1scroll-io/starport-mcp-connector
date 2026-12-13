/**
 * Starport MCP — Vercel serverless entrypoint.
 *
 * Serves a stateless Streamable HTTP MCP endpoint. The route is exposed at
 * `/mcp` via a rewrite in vercel.json (source /mcp -> /api/mcp).
 *
 * Security model (read-only):
 *   - No key material exists anywhere in this bundle.
 *   - Addresses/mints are inputs only; they are never persisted and never
 *     logged (see src/tools.ts and src/ratelimit.ts).
 *   - Per-IP rate limit (best-effort, see src/ratelimit.ts).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildServer } from "../src/mcp.js";
import { allow, clientIp, prune } from "../src/ratelimit.js";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID, Accept",
};

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    res.setHeader(k, v);
  }

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  // Rate limit by client IP. Addresses are never used as keys.
  const ip = clientIp(req);
  prune();
  if (!allow(ip)) {
    res.statusCode = 429;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Too many requests — try again shortly." }, id: null }));
    return;
  }

  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({
    // Stateless: no session management, ideal for serverless.
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (err) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null }));
    }
    // Never log request bodies or addresses.
    console.error("[starport-mcp] request failed:", (err as Error)?.message);
  }
}
