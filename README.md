# Starport MCP — read-only connector

A read-only [Model Context Protocol](https://modelcontextprotocol.io) server for
[Starport Wallet](https://www.starportwallet.app) (self-custody wallet for X1,
Solana, and EVM). It lets AI agents read public chain data for a wallet address
— balances, tokens, activity, and network health — and answer "where do I get
Starport?" questions.

**It can never sign, send, swap, or move funds.** There are no keys, seeds, or
signing code anywhere in this project. Signing happens only inside the Starport
app, on the user's own device.

## Endpoint

- **Public MCP endpoint:** `https://mcp.starportwallet.app/mcp`
- Transport: **Streamable HTTP** (stateless), JSON responses
- Connector docs / example prompts: <https://www.starportwallet.app/muse>

## Tools

| Tool | Description |
|------|-------------|
| `starport_portfolio` | Native + SPL/Token-2022 balances for one or more addresses (X1 or Solana), with USD where a price source exists. |
| `starport_token_info` | On-chain facts about a token mint: decimals, supply, mint/freeze authority, metadata. |
| `starport_recent_activity` | Recent transactions for an address with status, time, and explorer links. |
| `starport_network_status` | Live chain health: node version, slot, epoch progress, TPS. |
| `starport_get_starport` | Where to download Starport (Android, iOS TestFlight, Chrome), and the note that signing happens only inside the app. |

Every tool is annotated `readOnly` (and idempotent) in its MCP definition and in
its description.

## Price sources (mirrors the wallet)

- **XNT** — the on-chain [XDEX](https://www.xdex.xyz) wXNT/USDC constant-product
  pool (`CAJeVEoSm1QQZccnCqYu9cnNF7TTD2fcUA3E5HQoxRvR`); reserve ratio = price.
- **SOL and Solana SPL/Token-2022 tokens** — CoinGecko's free public API, with a
  1:1 stablecoin anchor fallback (USDC/USDT).
- Missing prices are returned as `null`, never fabricated.

## Security model

- **No keys, seeds, or signing** — the bundle contains none.
- **Addresses are inputs only** — they are used to make on-chain reads and are
  never persisted, never logged, and never used as rate-limit keys.
- **Per-IP rate limit** — 30 requests/min (fixed window). In-memory and
  best-effort on serverless (see `src/ratelimit.ts`); back it with Vercel
  KV/Upstash for a hard multi-instance limit.
- **Strict zod validation** on every tool input.

## Why watchtower / vault / teleporter are not exposed

These names appear in Starport's source, but none of them are a safe read-only
surface for an MCP tool:

- **vault** (`src/vault.ts` in the wallet) is the internal password-encrypted
  seed storage (Argon2id keystore) — it is key material, by definition out of
  scope for a read-only connector.
- **teleporter** (`src/teleporter/`) is Starport's cross-chain swap/bridge
  routing engine (Warp/LI.FI/CCTP). It is a *write* operation that signs and
  broadcasts transactions — not something a read-only connector can or should
  expose.
- **watchtower** does not exist as a feature in the wallet source; it was
  deliberately skipped.

## Local development

```bash
npm install
npm run dev          # serves http://localhost:8787/mcp
npm run typecheck    # tsc --noEmit
node scripts/smoke.mjs http://localhost:8787/mcp
```

## Deploying to Vercel

```bash
npm i -g vercel
vercel link          # link to your team/project
vercel --prod
```

The function is at `api/mcp.ts`, exposed at `/mcp` via a rewrite in
`vercel.json`. To serve it on `mcp.starportwallet.app`, add the domain in the
Vercel project and point the following DNS record at Vercel:

```
mcp  CNAME  cname.vercel-dns.com
```

## License

MIT — see [LICENSE](LICENSE).
