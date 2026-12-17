/**
 * Agent-loop demo: a real Vercel AI SDK `generateText` + `tool()` loop over the
 * three Blockchain IQ x402 tools.
 *
 *   pnpm demo:agent            # DEFAULT: offline. Scripted mock model + localhost mock seller. $0, no network.
 *   pnpm demo:agent -- --live  # Opt-in real model. Needs OPENAI_API_KEY or ANTHROPIC_API_KEY
 *                              #   AND BIQ_PRIVATE_KEY; may spend real USDC on Base (<= $0.05 per call).
 *   pnpm demo:agent -- --mock  # Force the zero-cost offline mode even if keys are exported.
 *
 * Mock mode never reads BIQ_PRIVATE_KEY, never opens a non-loopback socket and
 * never moves USDC: it signs x402 authorizations with a throwaway random key
 * for a 127.0.0.1 server that serves clearly-labelled example fixtures.
 */
import { generatePrivateKey } from "viem/accounts";
import { createBiqTools } from "../src/biq-tools.ts";
import { BIQ_BASE_PAY_TO, BIQ_DEFAULT_MAX_USD_PER_CALL } from "../src/biq-x402.ts";
import {
  BIQ_AGENT_PROMPT,
  createLiveBiqModel,
  createScriptedBiqModel,
  runBiqAgent,
  selectAgentMode,
} from "../src/biq-agent.ts";
import { MOCK_RESOURCES, syntheticTx, startBiqMockSeller, type MockResourcePath } from "../src/biq-fixtures.ts";

interface StepContentPart {
  type: string;
  text?: string;
  toolName?: string;
  toolCallId?: string;
  error?: unknown;
}

interface ToolResultView {
  toolName: string;
  output?: {
    path?: string;
    status?: number;
    transaction?: string | null;
    network?: string | null;
  };
}

const PRICE_LABEL_BY_TOOL: Record<string, string> = {
  biqMarketBrief: MOCK_RESOURCES["/brief"].priceLabel,
  biqStablecoinSupply: MOCK_RESOURCES["/stablecoins"].priceLabel,
  biqEventRisk: MOCK_RESOURCES["/event-risk"].priceLabel,
};
const PATH_BY_TOOL: Record<string, MockResourcePath> = {
  biqMarketBrief: "/brief",
  biqStablecoinSupply: "/stablecoins",
  biqEventRisk: "/event-risk",
};
const LIST_PRICE_BY_PATH: Record<string, number> = {
  "/brief": MOCK_RESOURCES["/brief"].listPriceUsd,
  "/stablecoins": MOCK_RESOURCES["/stablecoins"].listPriceUsd,
  "/event-risk": MOCK_RESOURCES["/event-risk"].listPriceUsd,
};

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

interface PrintedTranscript {
  steps: number;
  successfulTools: string[];
  failedTools: string[];
  listPriceTotalUsd: number;
}

function printTranscript(result: Awaited<ReturnType<typeof runBiqAgent>>, modeLabel: string): PrintedTranscript {
  console.log(`Mode: ${modeLabel}`);
  console.log(`Prompt: ${BIQ_AGENT_PROMPT}\n`);
  console.log(`AI SDK generateText loop finished in ${result.steps.length} step(s):\n`);
  const successfulTools: string[] = [];
  const failedTools: string[] = [];
  let listPriceTotalUsd = 0;

  for (const step of result.steps) {
    const parts = step.content as unknown as StepContentPart[];
    const texts = parts.filter((p) => p.type === "text" && p.text).map((p) => p.text as string);
    console.log(`Step ${step.stepNumber + 1}  (finishReason=${String(step.finishReason)})`);
    for (const text of texts) console.log(`  model: ${text.replace(/\n/g, "\n         ")}`);
    for (const call of step.toolCalls) {
      const price = PRICE_LABEL_BY_TOOL[call.toolName] ?? "(not a BIQ tool)";
      console.log(`  tool-call   ${call.toolName}(${JSON.stringify(call.input)})   list price ${price}`);
    }
    for (const rawResult of step.toolResults) {
      const toolResult = rawResult as unknown as ToolResultView;
      const output = toolResult.output ?? {};
      const path = output.path ?? "?";
      const tx = output.transaction ?? "none";
      if (typeof output.status === "number" && output.status >= 200 && output.status < 300) {
        successfulTools.push(toolResult.toolName);
        listPriceTotalUsd += LIST_PRICE_BY_PATH[path] ?? 0;
      } else {
        failedTools.push(toolResult.toolName);
      }
      console.log(
        `  tool-result ${toolResult.toolName}: GET ${path} -> HTTP ${String(output.status ?? "?")}, tx ${tx}, network ${String(output.network ?? "?")}`,
      );
    }
    for (const part of parts) {
      if (part.type === "tool-error") {
        failedTools.push(part.toolName ?? "unknown");
        console.log(`  tool-error  ${part.toolName ?? "unknown"}: ${errorText(part.error)}`);
      }
    }
    console.log("");
  }

  console.log("--- Final answer ------------------------------------------------------------");
  console.log(result.text);
  console.log("------------------------------------------------------------------------------\n");
  return { steps: result.steps.length, successfulTools, failedTools, listPriceTotalUsd };
}

async function runOfflineDemo(): Promise<void> {
  const seller = await startBiqMockSeller();
  try {
    // Throwaway, unfunded key: generated fresh for this process and never printed.
    const tools = createBiqTools({
      privateKey: generatePrivateKey(),
      baseUrl: seller.url,
      maxAmountPerPayment: BIQ_DEFAULT_MAX_USD_PER_CALL,
      allowedPayTo: [BIQ_BASE_PAY_TO],
    });
    const model = createScriptedBiqModel();
    console.log("Blockchain IQ x402 agent-loop demo — Vercel AI SDK generateText + tool()");
    console.log("Data: EXAMPLE FIXTURES only (offline localhost mock seller); transaction hashes are synthetic, not on-chain.\n");

    const result = await runBiqAgent({ model, tools });
    const summary = printTranscript(result, "MOCK — offline scripted model + localhost mock seller, no real payment");

    console.log("Localhost mock seller transcript (127.0.0.1 only):");
    for (const request of seller.requests) {
      const statusLabel = request.status === 402 ? "402 Payment Required (unpaid probe)" : request.status === 200 ? "200 OK (PAYMENT-SIGNATURE retry, synthetic settlement)" : `HTTP ${request.status}`;
      console.log(`  ${String(request.sequence).padStart(2, " ")}. ${request.method} ${request.path.padEnd(13)} ${String(request.status)}  ${request.signed ? "signed" : "no payment header"}  — ${statusLabel}`);
    }
    console.log("");

    const problems: string[] = [];
    if (summary.steps !== 3) problems.push(`expected 3 AI SDK steps, got ${summary.steps}`);
    const expectedTools = ["biqMarketBrief", "biqStablecoinSupply", "biqEventRisk"];
    for (const tool of expectedTools) {
      if (!summary.successfulTools.includes(tool)) problems.push(`${tool} did not return a successful tool result`);
      const path = PATH_BY_TOOL[tool];
      if (!result.text.includes(syntheticTx(path))) {
        problems.push(`final answer does not cite the synthetic receipt for ${tool}`);
      }
    }
    if (model.doGenerateCalls.length !== 3) problems.push(`expected 3 model calls, got ${model.doGenerateCalls.length}`);
    if (seller.requests.length !== 6) problems.push(`expected 6 localhost requests (3 unpaid probes + 3 signed retries), got ${seller.requests.length}`);
    for (const path of Object.keys(MOCK_RESOURCES) as MockResourcePath[]) {
      const forPath = seller.requests.filter((r) => r.path === path);
      if (forPath.length !== 2 || forPath[0].status !== 402 || forPath[0].signed || forPath[1].status !== 200 || !forPath[1].signed) {
        problems.push(`${path}: expected unpaid 402 then signed 200, got ${JSON.stringify(forPath)}`);
      }
    }
    if (summary.failedTools.length !== 0) problems.push(`unexpected failed tools: ${summary.failedTools.join(", ")}`);
    if (Math.abs(summary.listPriceTotalUsd - 0.08) > 1e-9) problems.push(`expected simulated list-price total $0.08, got $${summary.listPriceTotalUsd}`);

    console.log("Self-check:");
    console.log(`  - AI SDK step loop: ${summary.steps} model turns, ${model.doGenerateCalls.length} generate calls, 3/3 tools executed`);
    console.log(`  - Wire: ${seller.requests.length} localhost HTTP requests = 3 x (402 unpaid probe + 200 signed retry)`);
    console.log(`  - Simulated list-price total: $${summary.listPriceTotalUsd.toFixed(2)} (mock only)`);
    console.log("  - No BIQ_PRIVATE_KEY was read; the throwaway key is unfunded and only used against 127.0.0.1.");
    console.log("  - No real USDC moved. Fixtures are example data and tx hashes are synthetic mock receipts.");
    if (problems.length > 0) {
      for (const problem of problems) console.error(`  FAIL: ${problem}`);
      process.exitCode = 1;
    } else {
      console.log("OK: real generateText() + tool() loop completed: tool-call -> tool-result -> follow-up tool-call -> final text.");
    }
  } finally {
    await seller.close();
  }
}

async function runLiveDemo(provider: "openai" | "anthropic", modelId: string): Promise<void> {
  console.log("Blockchain IQ x402 agent-loop demo — Vercel AI SDK generateText + tool()");
  console.log("Mode: LIVE — real provider model + real Blockchain IQ endpoints.");
  console.log(`Provider model: ${provider}:${modelId}`);
  console.log(
    `WARNING: this mode is billed by your model provider AND may spend real USDC on Base: list prices are $0.01 + $0.02 + $0.05 = $0.08 if each tool is called once (per-call ceiling ${BIQ_DEFAULT_MAX_USD_PER_CALL}, exact/Base/USDC/payTo allowlist enforced before signing).`,
  );
  console.log("The model may call tools more than once; the loop stops after 6 model turns.\n");

  const tools = createBiqTools({
    maxAmountPerPayment: BIQ_DEFAULT_MAX_USD_PER_CALL,
    allowedPayTo: [BIQ_BASE_PAY_TO],
  });
  const model = await createLiveBiqModel(provider, modelId);
  const result = await runBiqAgent({ model, tools });
  const summary = printTranscript(result, `LIVE — ${provider}:${modelId}, real provider calls + real x402 payments`);
  console.log(`Tool results: ${summary.successfulTools.length} succeeded, ${summary.failedTools.length} failed.`);
  console.log(`List-price estimate for succeeded calls: $${summary.listPriceTotalUsd.toFixed(2)} USDC on Base (actual settlement amounts are in each tool's paymentResponse receipt).`);
  if (summary.successfulTools.length === 0) {
    console.error("No tool succeeded; check BIQ_PRIVATE_KEY funding, the provider key, and the live seller's terms.");
    process.exitCode = 1;
  }
}

const wantsHelp = process.argv.includes("--help") || process.argv.includes("-h");
if (wantsHelp) {
  console.log("Usage: pnpm demo:agent [-- --live] [-- --mock]");
  console.log("  (default)  offline scripted mock model + localhost mock seller: $0, no network");
  console.log("  --live     real provider model (OPENAI_API_KEY or ANTHROPIC_API_KEY) + real BIQ calls (BIQ_PRIVATE_KEY required; may spend USDC)");
  console.log("  --mock     force offline mode");
  console.log("Optional env for --live: BIQ_AGENT_PROVIDER=openai|anthropic, BIQ_AGENT_MODEL=<model id>");
  process.exit(0);
}

const decision = selectAgentMode();
console.log(`Mode decision: ${decision.mode.toUpperCase()} — ${decision.reason}`);
if (decision.mode === "live" && decision.provider && decision.model) {
  await runLiveDemo(decision.provider, decision.model);
} else {
  await runOfflineDemo();
}
