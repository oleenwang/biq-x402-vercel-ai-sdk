/**
 * Make ONE real paid call through the Vercel AI SDK tool and print the result
 * plus the x402 settlement receipt. Costs $0.01 USDC on Base.
 *
 *   BIQ_PRIVATE_KEY=0x... npm run paid
 *
 * The key is read from the environment only; never commit it. The wallet needs
 * USDC on Base, no ETH (EIP-3009 settlement is submitted by the facilitator).
 */
import { createBiqTools } from "../src/biq-tools.ts";

const tools = createBiqTools();
const toolName = (process.argv[2] ?? "biqMarketBrief") as keyof typeof tools;
const selected = tools[toolName];
if (!selected || typeof selected.execute !== "function") {
  console.error(`Unknown tool "${String(toolName)}". Use one of: ${Object.keys(tools).join(", ")}`);
  process.exit(1);
}

const result = await selected.execute({} as never, { toolCallId: `paid-${Date.now()}`, messages: [] });
console.log(JSON.stringify(result, null, 2));
if (result.transaction) {
  console.log(`\nSettled on Base: https://basescan.org/tx/${result.transaction}`);
}
