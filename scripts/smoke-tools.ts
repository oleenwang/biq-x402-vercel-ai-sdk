/**
 * Key-free smoke test: constructs the three AI SDK tools and the x402 v2
 * payment client with a throwaway key. Makes no network calls and spends
 * nothing.
 *
 *   node scripts/smoke-tools.ts
 */
import { generatePrivateKey } from "viem/accounts";
import { createBiqPaidFetch } from "../src/biq-x402.ts";
import { createBiqTools } from "../src/biq-tools.ts";

const throwawayKey = generatePrivateKey();
const tools = createBiqTools({ privateKey: throwawayKey });
const names = Object.keys(tools);
if (names.join(",") !== "biqMarketBrief,biqStablecoinSupply,biqEventRisk") {
  console.error(`Unexpected tools: ${names.join(",")}`);
  process.exit(1);
}
for (const [name, t] of Object.entries(tools)) {
  if (!t.description || typeof t.execute !== "function" || !t.inputSchema) {
    console.error(`Tool ${name} is not a complete AI SDK tool.`);
    process.exit(1);
  }
  console.log(`${name}: description=${t.description.length} chars, schema=${JSON.stringify(t.inputSchema)}`);
}
const client = createBiqPaidFetch({ privateKey: throwawayKey });
console.log(`x402 client ready, throwaway payer=${client.account.address}, baseUrl=${client.baseUrl}`);
console.log("OK: tools + x402 client construct without network access or a funded wallet.");
