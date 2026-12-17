/**
 * Make ONE real paid call through the Vercel AI SDK tool and print the result
 * plus the x402 settlement receipt. Costs at most $0.05 USDC on Base (the
 * default per-call ceiling; /brief is $0.01, the default tool).
 *
 *   BIQ_PRIVATE_KEY=0x... npm run paid
 *   node scripts/paid-call.ts biqStablecoinSupply   # $0.02
 *   node scripts/paid-call.ts biqEventRisk         # $0.05
 *
 * The key is read from the environment only; never commit it. The wallet needs
 * USDC on Base, no ETH (EIP-3009 settlement is submitted by the facilitator).
 * If Blockchain IQ changes its price above the per-call ceiling, the call is
 * refused before anything is signed.
 */
import { createBiqTools } from "../src/biq-tools.ts";
import type { BiqPaidResponse } from "../src/biq-x402.ts";

const tools = createBiqTools();
const toolName = process.argv[2] ?? "biqMarketBrief";
const selected = (tools as Record<string, unknown>)[toolName];
if (!selected || typeof (selected as { execute?: unknown }).execute !== "function") {
  console.error(`Unknown tool "${toolName}". Use one of: ${Object.keys(tools).join(", ")}`);
  process.exit(1);
}

// AI SDK v7's Tool type also covers streaming tools (AsyncIterable) and
// context-bearing tools. These three tools are plain context-free tools whose
// execute always resolves to one BiqPaidResponse, so narrow that union here.
type DirectTool = {
  execute: (input: never, options: { toolCallId: string; messages: []; context: never }) => Promise<BiqPaidResponse<unknown>>;
};
const direct = selected as DirectTool;
const result = await direct.execute({} as never, {
  toolCallId: `paid-${Date.now()}`,
  messages: [],
  context: {} as never,
});
console.log(JSON.stringify(result, null, 2));
if (result.transaction) {
  console.log(`\nSettled on Base: https://basescan.org/tx/${result.transaction}`);
}
