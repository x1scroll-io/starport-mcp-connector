/**
 * Starport MCP — server factory.
 *
 * Builds a fresh McpServer with the five read-only Starport tools registered.
 * A new server is constructed per request (stateless Streamable HTTP), which is
 * the correct model for Vercel serverless.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { tools } from "./tools.js";

export function buildServer(): McpServer {
  const server = new McpServer(
    {
      name: "starport-mcp",
      title: "Starport Wallet",
      version: "0.1.0",
    },
    {
      capabilities: { tools: {} },
    },
  );

  for (const tool of tools) {
    // Each tool returns a plain data object; we wrap it in a CallToolResult
    // with both a human-readable JSON `content` block and machine-readable
    // `structuredContent` so MCP clients can render or type-check as they like.
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      async (args: Record<string, unknown>) => {
        const data = await tool.run(args as never);
        const text = JSON.stringify(data, null, 2);
        return {
          content: [{ type: "text" as const, text }],
          structuredContent: data as Record<string, unknown>,
        };
      },
    );
  }

  return server;
}
