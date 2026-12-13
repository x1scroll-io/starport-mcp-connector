/**
 * Starport MCP — RPC helpers.
 *
 * Thin wrapper over @solana/web3.js v1 for X1 and Solana (both SVM, same
 * address format). X1's public RPC is the wallet's own chain; Solana uses the
 * public mainnet endpoint. All calls are read-only (`getBalance`,
 * `getParsedTokenAccountsByOwner`, `getParsedAccountInfo`,
 * `getSignaturesForAddress`, `getVersion`, `getEpochInfo`, …).
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { CHAINS, type ChainId } from "./constants.js";

const connections = new Map<ChainId, Connection>();

export function conn(chain: ChainId): Connection {
  let c = connections.get(chain);
  if (!c) {
    c = new Connection(CHAINS[chain].rpc, "confirmed");
    connections.set(chain, c);
  }
  return c;
}

/**
 * Validate a base58 address/mint. Throws a clean error rather than letting an
 * invalid string fall through to an RPC error. Addresses are treated strictly
 * as inputs — never stored, never logged.
 */
export function pub(address: string): PublicKey {
  try {
    return new PublicKey(address);
  } catch {
    throw new Error(`Not a valid base58 address: ${address}`);
  }
}

/** Number of lamports per whole unit (9 decimals on both chains). */
export const LAMPORTS_PER_UNIT = 1e9;
