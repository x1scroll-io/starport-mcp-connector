/**
 * Starport MCP — shared constants.
 *
 * Read-only by design. Nothing in this server holds, derives, or signs with
 * any key material. Addresses and mints are plain inputs, used only to make
 * on-chain reads and never persisted or logged.
 */

/** Canonical Starport Wallet site. starportwallet.com is deprecated/dead. */
export const SITE = "https://www.starportwallet.app";
export const TESTFLIGHT = "https://testflight.apple.com/join/1wd3CJ2W";
export const PLAY = "https://play.google.com/store/apps/details?id=io.starport.mobile";

/** SPL / Token-2022 program ids (identical on Solana and X1). */
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export interface ChainConfig {
  label: string;
  native: string;
  nativeDecimals: number;
  rpc: string;
  explorerTx: (sig: string) => string;
  explorerAddr: (addr: string) => string;
}

export const CHAINS: Record<"x1" | "solana", ChainConfig> = {
  x1: {
    label: "X1 Mainnet",
    native: "XNT",
    nativeDecimals: 9,
    rpc: "https://rpc.mainnet.x1.xyz",
    explorerTx: (s) => `https://explorer.x1.xyz/tx/${s}`,
    explorerAddr: (a) => `https://explorer.x1.xyz/address/${a}`,
  },
  solana: {
    label: "Solana Mainnet",
    native: "SOL",
    nativeDecimals: 9,
    rpc: "https://api.mainnet-beta.solana.com",
    explorerTx: (s) => `https://solscan.io/tx/${s}`,
    explorerAddr: (a) => `https://solscan.io/account/${a}`,
  },
};

export type ChainId = keyof typeof CHAINS;

/**
 * XNT price source: the on-chain XDEX wXNT/USDC constant-product pool on X1.
 * The two vault token accounts below were verified live (see the wallet's
 * src/x1price.ts). Reserves ratio IS the market price. No API key required.
 */
export const XNT_USDC_POOL = "CAJeVEoSm1QQZccnCqYu9cnNF7TTD2fcUA3E5HQoxRvR";
export const XNT_VAULT = "8wvV4HKBDFMLEUkVWp1WPNa5ano99XCm3f9t3troyLb"; // wXNT (9 dp)
export const USDC_VAULT = "7iw2adw8Af7x3pY7gj5RwczFXuGjCoX92Gfy3avwXQtg"; // USDC (6 dp)

/** Wrapped-native mint (identical sentinel on Solana and X1). */
export const WXNT_MINT = "So11111111111111111111111111111111111111112";
/** X1 native USDC mint (from the XDEX pool above). */
export const X1_USDC_MINT = "B69chRzqzDCmdB5WYB8NRu5Yv5ZA95ABiZcdzCgGm9Tq";

/** Solana USDC (native) mint. */
export const SOL_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/** Solana USDT mint. */
export const SOL_USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

/**
 * Best-effort hardcoded USD anchors (1:1 stables) used as a fallback when a
 * live price source is unavailable. XNT/wXNT are deliberately NOT pinned —
 * they are always priced from the live XDEX pool.
 */
export const STABLE_ANCHORS: Record<string, number> = {
  [SOL_USDC_MINT]: 1,
  [SOL_USDT_MINT]: 1,
  [X1_USDC_MINT]: 1,
};
