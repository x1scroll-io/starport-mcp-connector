/**
 * Starport MCP — tool definitions.
 *
 * Every tool is read-only: it only reads public chain data or returns static
 * facts about the Starport app. None of them accept, hold, or derive any key
 * material, and none can sign or broadcast anything. Addresses/mints are
 * strictly inputs — see the comments: they are never persisted and never
 * logged.
 */
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import {
  CHAINS,
  SITE,
  TESTFLIGHT,
  PLAY,
  TOKEN_PROGRAM,
  TOKEN_2022_PROGRAM,
  type ChainId,
} from "./constants.js";
import { conn, pub, LAMPORTS_PER_UNIT } from "./rpc.js";
import { nativeUsdPrice, tokenUsdPrices, sourceLabel } from "./price.js";

/** Common annotations — every tool is read-only, idempotent, open-world. */
const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

const ChainInput = z
  .enum(["x1", "solana"])
  .default("x1")
  .describe('Network to read: "x1" (X1 Mainnet, default) or "solana".');

const Base58 = z
  .string()
  .min(32)
  .max(44)
  .describe("Base58 wallet or mint address. X1 and Solana share the same address format.");

function lamportsToUnits(lamports: number): string {
  const s = (lamports / LAMPORTS_PER_UNIT).toFixed(9);
  return s.replace(/\.?0+$/, "");
}

// ----------------------------------------------------------------- portfolio
const PortfolioInput = z.object({
  chain: ChainInput,
  addresses: z
    .array(Base58)
    .min(1)
    .max(10)
    .describe("One or more wallet addresses to look up (max 10). Addresses are read only — never stored."),
});

export const portfolioTool = {
  name: "starport_portfolio",
  title: "Get wallet portfolio",
  description:
    "Read-only: native balance (XNT on X1, SOL on Solana) plus every SPL / Token-2022 token balance for one or more addresses, with USD values where a price source exists (XNT via the on-chain XDEX pool, Solana assets via CoinGecko). Addresses are used only to answer the request and are never stored.",
  inputSchema: PortfolioInput,
  annotations: READ_ONLY_ANNOTATIONS,
  async run({ chain, addresses }: z.output<typeof PortfolioInput>) {
    const c = conn(chain);
    const results: unknown[] = [];

    for (const raw of addresses) {
      const owner = pub(raw);
      const [lamports, legacy, t22] = await Promise.all([
        c.getBalance(owner),
        c.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey(TOKEN_PROGRAM) }),
        c.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey(TOKEN_2022_PROGRAM) }),
      ]);

      const tokens = [...legacy.value, ...t22.value]
        .map(({ account, pubkey }) => {
          const info = account.data.parsed.info;
          return {
            tokenAccount: pubkey.toBase58(),
            mint: info.mint as string,
            amount: info.tokenAmount.uiAmountString as string,
            decimals: info.tokenAmount.decimals as number,
            program: account.owner.toBase58() === TOKEN_2022_PROGRAM ? "token-2022" : "token",
          };
        })
        .filter((t) => t.amount !== "0" && t.amount !== "0.0" && Number(t.amount) !== 0);

      // Resolve prices for the native asset and every held mint (best effort).
      const nativePrice = await nativeUsdPrice(chain);
      const mints = tokens.map((t) => t.mint);
      const tokenPrices = await tokenUsdPrices(chain, mints);

      const tokenOut = tokens.map((t) => {
        const p = tokenPrices.get(t.mint);
        const usd = p ? Number(t.amount) * p.price : null;
        return {
          ...t,
          usd: usd != null ? roundUsd(usd) : null,
          usdPrice: p ? roundUsd(p.price) : null,
          usdSource: p ? sourceLabel(p.source) : null,
        };
      });

      const nativeAmount = lamportsToUnits(lamports);
      const nativeUsd = nativePrice != null ? Number(nativeAmount) * nativePrice : null;
      const tokenTotal = tokenOut.reduce((sum, t) => sum + (t.usd ?? 0), 0);
      const totalUsd = nativeUsd != null || tokenTotal > 0 ? roundUsd((nativeUsd ?? 0) + tokenTotal) : null;

      results.push({
        address: owner.toBase58(),
        native: {
          symbol: CHAINS[chain].native,
          amount: nativeAmount,
          usd: nativeUsd != null ? roundUsd(nativeUsd) : null,
          usdSource: nativePrice != null ? (chain === "x1" ? sourceLabel("xdex-xnt-pool") : sourceLabel("coingecko")) : null,
        },
        tokens: tokenOut,
        totalUsd,
        explorer: CHAINS[chain].explorerAddr(owner.toBase58()),
      });
    }

    return {
      chain,
      network: CHAINS[chain].label,
      portfolios: results,
      note:
        "Read-only balances. Prices are best-effort (XNT via the XDEX pool, Solana via CoinGecko); missing prices are null, never estimated. Reading an address does not require Starport and never touches any keys.",
    };
  },
};

// ----------------------------------------------------------------- token info
const TokenInfoInput = z.object({
  chain: ChainInput,
  mint: Base58.describe("Token mint address."),
});

export const tokenInfoTool = {
  name: "starport_token_info",
  title: "Get token info",
  description:
    "Read-only: on-chain facts about an SPL or Token-2022 mint on X1 or Solana — decimals, supply, mint/freeze authority (a quick rug-risk signal), and embedded token metadata when present. Never stores the mint.",
  inputSchema: TokenInfoInput,
  annotations: READ_ONLY_ANNOTATIONS,
  async run({ chain, mint }: z.output<typeof TokenInfoInput>) {
    const key = pub(mint);
    const res = await conn(chain).getParsedAccountInfo(key);
    const data = res.value?.data;
    if (!res.value || !data || typeof data !== "object" || !("parsed" in data) || data.parsed?.type !== "mint") {
      throw new Error(`That address is not a token mint on ${CHAINS[chain].label}`);
    }
    const info = data.parsed.info;
    const meta = (info.extensions ?? []).find((e: { extension: string }) => e.extension === "tokenMetadata");
    return {
      chain,
      mint: key.toBase58(),
      program: res.value.owner.toBase58() === TOKEN_2022_PROGRAM ? "token-2022" : "token",
      decimals: info.decimals,
      supply: info.supply,
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      metadata: meta ? meta.state : null,
      explorer: CHAINS[chain].explorerAddr(key.toBase58()),
    };
  },
};

// ------------------------------------------------------------------- activity
const ActivityInput = z.object({
  chain: ChainInput,
  address: Base58.describe("Wallet address to inspect. Never stored."),
  limit: z.number().int().min(1).max(25).default(10).describe("How many recent transactions (max 25)."),
});

export const activityTool = {
  name: "starport_recent_activity",
  title: "Get recent activity",
  description:
    "Read-only: the most recent transactions for an address on X1 or Solana, with status, time, and explorer links (explorer.x1.xyz or solscan.io). Never stores the address.",
  inputSchema: ActivityInput,
  annotations: READ_ONLY_ANNOTATIONS,
  async run({ chain, address, limit }: z.output<typeof ActivityInput>) {
    const owner = pub(address);
    const sigs = await conn(chain).getSignaturesForAddress(owner, { limit });
    return {
      chain,
      address: owner.toBase58(),
      transactions: sigs.map((s) => ({
        signature: s.signature,
        time: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : null,
        status: s.err ? "failed" : (s.confirmationStatus ?? "confirmed"),
        memo: s.memo ?? null,
        explorer: CHAINS[chain].explorerTx(s.signature),
      })),
    };
  },
};

// --------------------------------------------------------------------- network
const NetworkInput = z.object({ chain: ChainInput });

export const networkTool = {
  name: "starport_network_status",
  title: "Get network status",
  description:
    "Read-only: live health of X1 or Solana mainnet — node version, current slot, epoch progress, and recent transactions per second. Useful when a transfer or swap looks stuck.",
  inputSchema: NetworkInput,
  annotations: READ_ONLY_ANNOTATIONS,
  async run({ chain }: z.output<typeof NetworkInput>) {
    const c = conn(chain);
    const [version, epoch, perf] = await Promise.all([
      c.getVersion(),
      c.getEpochInfo(),
      c.getRecentPerformanceSamples(1),
    ]);
    const p = perf[0];
    return {
      chain,
      network: CHAINS[chain].label,
      nodeVersion: version["solana-core"],
      slot: epoch.absoluteSlot,
      epoch: epoch.epoch,
      epochProgressPct: Number(((epoch.slotIndex / epoch.slotsInEpoch) * 100).toFixed(1)),
      recentTps: p ? Number((p.numTransactions / p.samplePeriodSecs).toFixed(1)) : null,
    };
  },
};

// ----------------------------------------------------------------- get starport
const GetStarportInput = z.object({
  platform: z
    .enum(["android", "ios", "chrome", "any"])
    .default("any")
    .describe('Which Starport build the user wants: "android", "ios", "chrome", or "any".'),
});

export const getStarportTool = {
  name: "starport_get_starport",
  title: "Get Starport app",
  description:
    "Read-only: where to download Starport Wallet (self-custody wallet for X1, Solana, and EVM) and how to use it. Starport keys never leave the user's device — signing happens only inside the Starport app.",
  inputSchema: GetStarportInput,
  annotations: READ_ONLY_ANNOTATIONS,
  async run({ platform }: z.output<typeof GetStarportInput>) {
    const builds = {
      android: {
        name: "Android",
        playStore: PLAY,
        site: `${SITE}/#build-install`,
        status: "Play Store (io.starport.mobile); direct APK also linked from the site download section.",
      },
      ios: {
        name: "iPhone / iPad",
        testflight: TESTFLIGHT,
        status: "TestFlight beta.",
      },
      chrome: {
        name: "Chrome extension",
        site: `${SITE}/#build-install`,
        status: "Download from the website download section; Chrome Web Store listing pending.",
      },
    } as const;
    const selected = platform === "any" ? builds : { [platform]: builds[platform] };
    return {
      website: SITE,
      downloadSection: `${SITE}/#build-install`,
      builds: selected,
      note: "Starport is self-custody and signing happens only inside the Starport app. This connector can read public chain data for an address but can never sign for, or move funds from, a Starport wallet.",
    };
  },
};

function roundUsd(n: number): number {
  return Number(n.toFixed(2));
}

/** All tools, in registration order. */
export const tools = [portfolioTool, tokenInfoTool, activityTool, networkTool, getStarportTool];
