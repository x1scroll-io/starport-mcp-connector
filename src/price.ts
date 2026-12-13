/**
 * Starport MCP — price sources (read-only, no keys).
 *
 * Two price paths, mirroring the wallet itself:
 *   1. XNT — the on-chain XDEX wXNT/USDC constant-product pool (reserve ratio).
 *   2. Solana assets — CoinGecko's free public API (native SOL + SPL mints by
 *      contract address), with a 1:1 stablecoin anchor fallback.
 *
 * Nothing here writes, signs, or persists. Prices are fetched live per request
 * with a short in-memory cache (per warm instance only) to stay polite to the
 * public rate-limited endpoints.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import {
  CHAINS,
  XNT_VAULT,
  USDC_VAULT,
  WXNT_MINT,
  X1_USDC_MINT,
  STABLE_ANCHORS,
  type ChainId,
} from "./constants.js";
import { conn } from "./rpc.js";

const WXNT_DECIMALS = 9;
const USDC_DECIMALS = 6;

// ---------------------------------------------------------------- tiny cache
const PRICE_TTL_MS = 60_000;
const nativeCache = new Map<string, { at: number; price: number }>();
const tokenCache = new Map<string, { at: number; prices: Record<string, number> }>();

async function coingecko(path: string): Promise<unknown> {
  const url = `https://api.coingecko.com/api/v3/${path}`;
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    // CoinGecko free tier is rate-limited; never hammer it.
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  return res.json();
}

/** Read a single token account's mint + amount from a parsed account. */
interface VaultRead {
  mint: string;
  amount: number; // human units
}

async function readVault(c: Connection, address: string): Promise<VaultRead | null> {
  const info = await c.getParsedAccountInfo(new PublicKey(address));
  const data = info.value?.data;
  if (!data || typeof data !== "object" || !("parsed" in data)) return null;
  const parsed = (data as { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } }).parsed;
  if (!parsed?.info) return null;
  const { mint, tokenAmount } = parsed.info;
  return {
    mint,
    amount: Number(tokenAmount.amount) / 10 ** tokenAmount.decimals,
  };
}

/** XNT price from the XDEX pool. Returns null if the pool can't be read. */
export async function xntUsdPrice(): Promise<number | null> {
  const cached = nativeCache.get("xnt");
  if (cached && Date.now() - cached.at < PRICE_TTL_MS) return cached.price;

  try {
    const c = conn("x1");
    const [xnt, usdc] = await Promise.all([readVault(c, XNT_VAULT), readVault(c, USDC_VAULT)]);
    if (
      !xnt ||
      !usdc ||
      xnt.mint !== WXNT_MINT ||
      usdc.mint !== X1_USDC_MINT ||
      !(xnt.amount > 0) ||
      !(usdc.amount > 0)
    ) {
      return cached?.price ?? null;
    }
    const price = usdc.amount / xnt.amount;
    nativeCache.set("xnt", { at: Date.now(), price });
    return price;
  } catch {
    return cached?.price ?? null;
  }
}

/** Native-unit USD price for a chain's native token (XNT via pool, SOL via CG). */
export async function nativeUsdPrice(chain: ChainId): Promise<number | null> {
  if (chain === "x1") return xntUsdPrice();
  const cached = nativeCache.get("sol");
  if (cached && Date.now() - cached.at < PRICE_TTL_MS) return cached.price;
  try {
    const j = (await coingecko("simple/price?ids=solana&vs_currencies=usd")) as {
      solana?: { usd?: number };
    };
    const price = j?.solana?.usd ?? null;
    if (price != null) nativeCache.set("sol", { at: Date.now(), price });
    return price;
  } catch {
    return cached?.price ?? null;
  }
}

/**
 * USD prices for a set of token mints on a chain (best effort).
 * - Solana: CoinGecko `simple/token_price/solana`, fallback stable anchors.
 * - X1: only the XDEX pool for wXNT and stable anchors; other X1 tokens have
 *   no public price source yet and return null (never a fabricated number).
 */
export async function tokenUsdPrices(
  chain: ChainId,
  mints: string[],
): Promise<Map<string, { price: number; source: string }>> {
  const out = new Map<string, { price: number; source: string }>();

  // Fallback anchors first (they never depend on a network call).
  for (const mint of mints) {
    if (mint in STABLE_ANCHORS) out.set(mint, { price: STABLE_ANCHORS[mint], source: "stablecoin-anchor" });
  }

  if (chain === "x1") {
    // wXNT is priced by the pool; the native XNT token itself isn't an SPL mint.
    if (mints.includes(WXNT_MINT)) {
      const p = await xntUsdPrice();
      if (p != null) out.set(WXNT_MINT, { price: p, source: "xdex-xnt-pool" });
    }
    return out;
  }

  // Solana: batch CoinGecko for the mints that still need a price.
  const pending = mints.filter((m) => !out.has(m));
  if (pending.length === 0) return out;

  const cacheKey = "sol:" + [...pending].sort().join(",");
  const cached = tokenCache.get(cacheKey);
  if (cached && Date.now() - cached.at < PRICE_TTL_MS) {
    for (const [mint, price] of Object.entries(cached.prices)) {
      if (price != null) out.set(mint, { price, source: "coingecko" });
    }
    return out;
  }

  try {
    const j = (await coingecko(
      `simple/token_price/solana?contract_addresses=${pending.join(",")}&vs_currencies=usd`,
    )) as Record<string, { usd?: number }>;
    const prices: Record<string, number> = {};
    for (const mint of pending) {
      const price = j?.[mint]?.usd ?? null;
      if (price != null) {
        out.set(mint, { price, source: "coingecko" });
        prices[mint] = price;
      }
    }
    tokenCache.set(cacheKey, { at: Date.now(), prices });
  } catch {
    // No live price available — leave the mint unpriced (honest null).
  }

  return out;
}

/** Human-readable label for a price source (for tool output transparency). */
export function sourceLabel(source: string): string {
  switch (source) {
    case "xdex-xnt-pool":
      return "XDEX wXNT/USDC pool (on-chain)";
    case "coingecko":
      return "CoinGecko";
    case "stablecoin-anchor":
      return "Stablecoin peg (1:1)";
    default:
      return source;
  }
}

export { WXNT_DECIMALS, USDC_DECIMALS, CHAINS };
