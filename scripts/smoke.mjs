/**
 * Raw JSON-RPC smoke test for the Starport MCP endpoint.
 *
 * Usage:
 *   node scripts/smoke.mjs [url]
 *   # default: http://localhost:8787/mcp
 *   node scripts/smoke.mjs https://mcp.starportwallet.app/mcp
 *
 * Exercises initialize -> tools/list -> one call per tool, printing each
 * response (truncated) and a final pass/fail summary. Read-only by design.
 */

const URL_ = process.argv[2] ?? "http://localhost:8787/mcp";

async function rpc(method, params, id) {
  const res = await fetch(URL_, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 500) };
  }
  return { status: res.status, json };
}

function brief(v, n = 400) {
  const s = JSON.stringify(v);
  return s.length > n ? s.slice(0, n) + `… (${s.length} chars)` : s;
}

let pass = 0;
let fail = 0;
function report(name, ok, detail) {
  console.log(`\n${ok ? "✅" : "❌"} ${name}`);
  if (detail) console.log("   " + detail.replace(/\n/g, "\n   "));
  ok ? pass++ : fail++;
}

const id = (n) => `smoke-${n}`;

async function main() {
  console.log(`Starport MCP smoke test → ${URL_}\n`);

  // 1. initialize
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "smoke", version: "0.0.1" },
  }, id(1));
  report(
    "initialize",
    init.status === 200 && init.json?.result?.serverInfo?.name === "starport-mcp",
    `serverInfo=${brief(init.json?.result?.serverInfo)}`,
  );

  // 2. tools/list
  const list = await rpc("tools/list", {}, id(2));
  const names = list.json?.result?.tools?.map((t) => t.name) ?? [];
  report(
    "tools/list",
    Array.isArray(names) && names.length === 5,
    `tools=${names.join(", ")}`,
  );

  // 3. one call per tool
  const calls = [
    ["starport_network_status", { chain: "x1" }],
    ["starport_get_starport", { platform: "any" }],
    ["starport_token_info", { chain: "solana", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" }],
    ["starport_portfolio", { chain: "solana", addresses: ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"] }],
    ["starport_recent_activity", { chain: "solana", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", limit: 3 }],
  ];

  for (let i = 0; i < calls.length; i++) {
    const [tool, args] = calls[i];
    const r = await rpc("tools/call", { name: tool, arguments: args }, id(10 + i));
    const err = r.json?.error;
    const hasContent = Array.isArray(r.json?.result?.content);
    report(
      `tools/call ${tool}`,
      r.status === 200 && !err && hasContent,
      err ? `error: ${brief(err)}` : `result=${brief(r.json?.result?.content?.[0]?.text ?? r.json?.result)}`,
    );
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("smoke crashed:", e);
  process.exit(1);
});
