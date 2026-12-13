/**
 * Local dev server for Starport MCP. Run with: npx tsx scripts/dev.ts
 * Serves the same stateless Streamable HTTP endpoint as the Vercel function,
 * on http://localhost:8787/mcp
 */
import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildServer } from "../src/mcp.js";
import { allow, clientIp, prune } from "../src/ratelimit.js";

const PORT = Number(process.env.PORT ?? 8787);

const httpServer = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID, Accept");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const ip = clientIp(req);
  prune();
  if (!allow(ip)) {
    res.statusCode = 429;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Too many requests" }, id: null }));
    return;
  }

  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (err) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null }));
    }
    console.error("[starport-mcp] request failed:", (err as Error)?.message);
  }
});

httpServer.listen(PORT, () => {
  console.log(`Starport MCP (dev) listening on http://localhost:${PORT}/mcp`);
});
