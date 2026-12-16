/**
 * Vercel AI SDK tools that buy Blockchain IQ data per call over x402 v2.
 *
 * Plug `createBiqTools()` into any AI SDK agent (`generateText`, `streamText`,
 * `ToolLoopAgent`) and the model decides when a fresh market brief, stablecoin
 * supply snapshot or event-risk report is worth $0.01-$0.05 of USDC on Base.
 * Each tool returns both the data and the on-chain settlement receipt.
 */
import { tool } from "ai";
import { z } from "zod";
import { biqPaidGet, type BiqPaidFetchOptions, type BiqPaidResponse } from "./biq-x402.ts";

export interface BiqMarketBrief {
  source?: string;
  asOf?: string;
  data?: {
    coins?: Array<{ symbol?: string; price?: number; change24h?: number; change7d?: number; change30d?: number }>;
    events?: Array<{ date?: string; time?: string; title?: string; category?: string; importance?: number }>;
    flags?: string[];
  };
  [key: string]: unknown;
}

export interface BiqStablecoinSupply {
  source?: string;
  asOf?: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BiqEventRisk {
  source?: string;
  asOf?: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Build the three tools. Payment credentials are read lazily from
 * `options.privateKey` or `process.env.BIQ_PRIVATE_KEY` at call time, so the
 * tools can be constructed at import time without exposing or requiring a key.
 */
export function createBiqTools(options: BiqPaidFetchOptions = {}) {
  return {
    /**
     * $0.01/call — the cheapest paid resource; ideal first call in a loop.
     */
    biqMarketBrief: tool({
      description:
        "Buy Blockchain IQ's Crypto Market Brief over x402 for $0.01 USDC on Base. Returns BTC/ETH/SOL/XRP prices with 24h/7d/30d moves and rank, scheduled macro and crypto events in the next 48 hours, and short risk flags. Refreshed every minute. Returns the data plus the x402 settlement transaction.",
      inputSchema: z.object({}),
      execute: async (): Promise<BiqPaidResponse<BiqMarketBrief>> => biqPaidGet<BiqMarketBrief>("/brief", options),
    }),

    /**
     * $0.02/call — Circle USDC & EURC supply and control snapshot.
     */
    biqStablecoinSupply: tool({
      description:
        "Buy Blockchain IQ's Circle USDC and EURC supply/control snapshot over x402 for $0.02 USDC on Base. Total supply, 1/7/30-day supply change, 7-day net issuance split, mint/burn counts, paused flag, implementation, role holders, blacklist count and last control event. Returns the data plus the x402 settlement transaction.",
      inputSchema: z.object({}),
      execute: async (): Promise<BiqPaidResponse<BiqStablecoinSupply>> =>
        biqPaidGet<BiqStablecoinSupply>("/stablecoins", options),
    }),

    /**
     * $0.05/call — dated US macro / crypto event risk calendar.
     */
    biqEventRisk: tool({
      description:
        "Buy Blockchain IQ's event-risk calendar over x402 for $0.05 USDC on Base. US data releases, central bank decisions, Treasury auctions and dated crypto/regulatory milestones, seven days ahead by default, each with its official source. Returns the data plus the x402 settlement transaction.",
      inputSchema: z.object({}),
      execute: async (): Promise<BiqPaidResponse<BiqEventRisk>> => biqPaidGet<BiqEventRisk>("/event-risk", options),
    }),
  };
}

export type BiqTools = ReturnType<typeof createBiqTools>;
