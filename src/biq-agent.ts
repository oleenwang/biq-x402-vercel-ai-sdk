/**
 * Agent loop over the Blockchain IQ x402 tools, built on the Vercel AI SDK.
 *
 * `runBiqAgent()` is a thin, honest wrapper around `generateText()` with a step
 * limit. The model chooses which of the three tools to call; the AI SDK parses
 * each tool call, runs the tool's `execute()`, feeds the tool result back to the
 * model, and repeats until the model writes a final answer (or the step limit
 * is reached).
 *
 * Two model backends are supported:
 *  - offline (default): `createScriptedBiqModel()` uses AI SDK's
 *    `MockLanguageModelV3` with a deterministic policy that reads the tool
 *    results it is given. Pair it with `createBiqTools({ baseUrl: mockSeller })`
 *    for a zero-cost, fully offline 3-tool loop.
 *  - live (`--live` + a provider key + BIQ_PRIVATE_KEY): a real provider model
 *    from `@ai-sdk/openai` or `@ai-sdk/anthropic` drives the same tools.
 *
 * Guardrails live in `src/biq-x402.ts` and are not bypassed by this loop:
 * every tool execution goes through `biqPaidGet()` with its $0.05 default
 * per-call ceiling and exact/Base/USDC/payTo policy.
 */
import { generateText, stepCountIs, type LanguageModel } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import type { BiqTools } from "./biq-tools.ts";
import { MOCK_RESOURCES, type MockResourcePath } from "./biq-fixtures.ts";

/** The question both the offline policy and a live model answer. */
export const BIQ_AGENT_PROMPT = [
  "Which stablecoin on Base has the largest supply right now, and is there any risk event in the next few days I should know about?",
  "You have a tiny data budget and three Blockchain IQ tools that buy fresh data per call over x402 in USDC on Base:",
  "biqMarketBrief ($0.01), biqStablecoinSupply ($0.02) and biqEventRisk ($0.05).",
  "Start with the cheapest fresh overview (biqMarketBrief); if it flags upcoming events, buy the stablecoin snapshot and the event-risk calendar so the answer is grounded.",
  "Cite the price and the x402 settlement transaction for every tool call. If a tool is refused or fails, say so plainly instead of guessing.",
].join(" ");

export type LiveAgentProvider = "openai" | "anthropic";
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
export const DEFAULT_ANTHROPIC_MODEL = "claude-3-5-haiku-latest";

export interface AgentModeOptions {
  argv?: readonly string[];
  env?: Record<string, string | undefined>;
}

export interface AgentModeDecision {
  mode: "mock" | "live";
  provider: LiveAgentProvider | null;
  model: string | null;
  reason: string;
}

function isUsablePrivateKey(value: string | undefined): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test((value ?? "").trim());
}

/**
 * Decide whether `scripts/agent-demo.ts` runs against a real provider or the
 * offline scripted model. Offline is the default even when provider keys are
 * present: live mode needs the explicit `--live` flag plus a provider key AND a
 * usable BIQ_PRIVATE_KEY (otherwise the tools could not pay for data anyway).
 * `--mock` always wins, so a demo run is safe by construction.
 */
export function selectAgentMode(options: AgentModeOptions = {}): AgentModeDecision {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const wantsLive = argv.includes("--live");
  const forcedMock = argv.includes("--mock");
  const mock = (reason: string): AgentModeDecision => ({ mode: "mock", provider: null, model: null, reason });

  if (forcedMock) return mock("--mock flag: offline mock model + localhost mock seller");
  if (!wantsLive) {
    return mock("default: offline mock model + localhost mock seller (pass --live with provider key + BIQ_PRIVATE_KEY to use a real model)");
  }

  const hasOpenAi = (env.OPENAI_API_KEY ?? "").trim().length > 0;
  const hasAnthropic = (env.ANTHROPIC_API_KEY ?? "").trim().length > 0;
  if (!hasOpenAi && !hasAnthropic) {
    return mock("--live requested but neither OPENAI_API_KEY nor ANTHROPIC_API_KEY is set; falling back to offline mock mode");
  }
  if (!isUsablePrivateKey(env.BIQ_PRIVATE_KEY)) {
    return mock("--live requested but BIQ_PRIVATE_KEY is missing or malformed; falling back to offline mock mode");
  }

  const preference = (env.BIQ_AGENT_PROVIDER ?? "").trim().toLowerCase();
  let provider: LiveAgentProvider;
  if (preference === "anthropic" && hasAnthropic) provider = "anthropic";
  else if (preference === "openai" && hasOpenAi) provider = "openai";
  else provider = hasOpenAi ? "openai" : "anthropic";

  const configuredModel = (env.BIQ_AGENT_MODEL ?? "").trim();
  const model = configuredModel || (provider === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_ANTHROPIC_MODEL);
  const keyEnv = provider === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY";
  return { mode: "live", provider, model, reason: `--live with ${keyEnv} and BIQ_PRIVATE_KEY` };
}

/**
 * Create a real provider model for live mode. Provider packages are loaded
 * lazily, so offline usage never reads a provider key. This function only
 * constructs the client; `runBiqAgent()` makes the network calls (which cost
 * provider tokens AND, through the tools, real USDC on Base).
 */
export async function createLiveBiqModel(provider: LiveAgentProvider, modelId: string): Promise<LanguageModel> {
  if (provider === "openai") {
    const { createOpenAI } = await import("@ai-sdk/openai");
    return createOpenAI({ apiKey: process.env.OPENAI_API_KEY })(modelId as never);
  }
  const { createAnthropic } = await import("@ai-sdk/anthropic");
  return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(modelId as never);
}

type MockGenerateResult = Awaited<ReturnType<MockLanguageModelV3["doGenerate"]>>;
type ModelContent = MockGenerateResult["content"];
type JsonRecord = Record<string, any>;

/** One tool result as the model sees it on the next turn. */
export interface ToolCallOutcome {
  toolName: string;
  ok: boolean;
  /** Tool output value when `ok` (for BIQ tools: path, status, data, receipt fields). */
  value?: unknown;
  /** Error text from the AI SDK when the tool threw or the call was invalid. */
  error?: string;
}

/**
 * Read the tool results from a LanguageModelV3 prompt (the same array the AI
 * SDK passes to a provider on the second and later turns). AI SDK v7 encodes
 * successful tool outputs as `{type:"json"}`, thrown tool errors as
 * `{type:"error-text"}`, and unknown/invalid tool calls the same way.
 */
export function readToolCallOutcomes(prompt: unknown): ToolCallOutcome[] {
  const messages = Array.isArray(prompt) ? (prompt as Array<{ role?: string; content?: unknown }>) : [];
  const outcomes: ToolCallOutcome[] = [];
  for (const message of messages) {
    if (message.role !== "tool" || !Array.isArray(message.content)) continue;
    for (const rawPart of message.content) {
      const part = rawPart as { type?: string; toolName?: string; output?: { type?: string; value?: unknown } };
      if (part.type !== "tool-result") continue;
      const toolName = part.toolName ?? "unknown";
      const output = part.output;
      if (output?.type === "json") {
        outcomes.push({ toolName, ok: true, value: output.value });
      } else if (output?.type === "text") {
        outcomes.push({ toolName, ok: true, value: output.value });
      } else if (output?.type === "error-text") {
        outcomes.push({ toolName, ok: false, error: typeof output.value === "string" ? output.value : "tool execution failed" });
      } else {
        outcomes.push({ toolName, ok: false, error: "tool returned an unrecognised output type" });
      }
    }
  }
  return outcomes;
}

function lastOutcome(outcomes: readonly ToolCallOutcome[], toolName: string): ToolCallOutcome | undefined {
  for (let i = outcomes.length - 1; i >= 0; i -= 1) {
    if (outcomes[i].toolName === toolName) return outcomes[i];
  }
  return undefined;
}

function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" ? (value as JsonRecord) : {};
}

function compactUsd(value: number): string {
  if (!Number.isFinite(value)) return "n/a";
  if (Math.abs(value) >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (Math.abs(value) >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  return `$${value.toFixed(2)}`;
}

function compactTokenAmount(symbol: string, value: number): string {
  const prefix = symbol.toUpperCase() === "EURC" ? "EUR " : "";
  if (!Number.isFinite(value)) return "n/a";
  if (Math.abs(value) >= 1e9) return `${prefix}${(value / 1e9).toFixed(2)}B`;
  if (Math.abs(value) >= 1e6) return `${prefix}${(value / 1e6).toFixed(2)}M`;
  return `${prefix}${value.toFixed(2)}`;
}

const TOOL_ORDER: ReadonlyArray<{ toolName: keyof BiqTools; path: MockResourcePath }> = [
  { toolName: "biqMarketBrief", path: "/brief" },
  { toolName: "biqStablecoinSupply", path: "/stablecoins" },
  { toolName: "biqEventRisk", path: "/event-risk" },
];

/** Build the scripted model's final answer from the tool results it actually received. */
function buildFinalAnswer(outcomes: readonly ToolCallOutcome[]): string {
  const brief = lastOutcome(outcomes, "biqMarketBrief");
  const supply = lastOutcome(outcomes, "biqStablecoinSupply");
  const risk = lastOutcome(outcomes, "biqEventRisk");
  const lines: string[] = [
    "Answer (grounded in offline example fixtures from the local mock seller - NOT live market data):",
    "",
  ];

  if (supply?.ok) {
    const rows = asRecord(asRecord(supply.value).data).data;
    const baseRows: JsonRecord[] = Array.isArray(rows) ? rows.filter((row: JsonRecord) => row?.chain === "base") : [];
    const ranked = [...baseRows].sort((a, b) => Number(b.totalSupply ?? 0) - Number(a.totalSupply ?? 0));
    if (ranked.length >= 2) {
      const largest = ranked[0];
      const runnerUp = ranked[1];
      const sevenDayChange = Number(largest.supplyChange?.d7 ?? 0);
      lines.push(
        `1) Largest stablecoin supply on Base: ${largest.token}. The snapshot reports ${largest.token} on Base at ${compactTokenAmount(String(largest.token), Number(largest.totalSupply))} total supply, ahead of ${runnerUp.token} on Base at ${compactTokenAmount(String(runnerUp.token), Number(runnerUp.totalSupply))}. ${largest.token} on Base changed ${sevenDayChange >= 0 ? "+" : "-"}${compactUsd(Math.abs(sevenDayChange)).replace("$", "$")} over 7 days and paused=${String(largest.paused)}.`,
      );
      lines.push(
        "   Scope: only the tokens in this snapshot are compared; EURC amounts are in euros as minted and are not FX-converted.",
      );
    } else if (ranked.length === 1) {
      lines.push(`1) Largest stablecoin supply on Base: ${ranked[0].token} (the only Base row in the snapshot).`);
    } else {
      lines.push("1) Largest stablecoin supply on Base: unavailable - the snapshot contained no Base rows.");
    }
  } else if (supply) {
    lines.push(`1) Largest stablecoin supply on Base: NOT AVAILABLE. biqStablecoinSupply failed: ${supply.error ?? "unknown error"}`);
  }

  if (risk?.ok) {
    const data = asRecord(asRecord(risk.value).data).data;
    const events: JsonRecord[] = Array.isArray(data?.events) ? data.events : [];
    const high = events.filter((event) => Number(event.importance) === 3);
    const titles = high
      .slice(0, 4)
      .map((event) => `${event.title} (${event.date}${event.time && event.time !== "TBD" ? ` ${event.time} ET` : ""}, importance ${event.importance})`);
    lines.push(
      `2) Risk events in the next ${String(data?.days ?? "?")} days: ${String(data?.highImportance ?? high.length)} high-importance events out of ${events.length} listed - ${titles.join("; ") || "none"}.`,
    );
    if (brief?.ok) {
      const rawFlags = asRecord(asRecord(brief.value).data).data?.flags;
      const flags: unknown[] = Array.isArray(rawFlags) ? rawFlags : [];
      if (flags.length > 0) lines.push(`   The market brief flags: ${flags.join(" | ")}.`);
    }
  } else if (risk) {
    lines.push(`2) Risk events: NOT AVAILABLE. biqEventRisk failed: ${risk.error ?? "unknown error"}`);
  }

  lines.push("", "Tool calls, list prices and settlement receipts:");
  let simulatedTotal = 0;
  for (const { toolName, path } of TOOL_ORDER) {
    const outcome = lastOutcome(outcomes, toolName);
    if (!outcome) continue;
    const resource = MOCK_RESOURCES[path];
    if (outcome.ok) {
      const value = asRecord(outcome.value);
      const tx = typeof value.transaction === "string" ? value.transaction : "none";
      simulatedTotal += resource.listPriceUsd;
      lines.push(`- ${toolName}: succeeded; ${resource.priceLabel} list price; receipt tx ${tx} (synthetic mock hash).`);
    } else {
      lines.push(`- ${toolName}: FAILED - ${outcome.error ?? "unknown error"}. No receipt was returned, so it is not counted as purchased.`);
    }
  }
  lines.push(
    `Simulated list-price total for succeeded mock calls: $${simulatedTotal.toFixed(2)} (mock only; no USDC moved).`,
  );
  return lines.join("\n");
}

function modelResult(content: ModelContent, finish: "stop" | "tool-calls"): MockGenerateResult {
  return {
    content,
    finishReason: { unified: finish, raw: finish === "tool-calls" ? "tool_calls" : "stop" },
    usage: {
      inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 0, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

/**
 * Deterministic offline "model" built on AI SDK's `MockLanguageModelV3`.
 *
 * It is a scripted policy, not an LLM: it inspects the tool results in the
 * prompt and follows a fixed plan.
 *   1. no tool results yet      -> call biqMarketBrief ($0.01)
 *   2. brief succeeded          -> call biqStablecoinSupply ($0.02) and biqEventRisk ($0.05) in parallel
 *   3. brief failed             -> stop and report; do not spend more
 *   4. supply + risk attempted  -> write the final answer from their actual results
 * Tool errors arrive as AI SDK `error-text` parts and are reported, never
 * silently treated as success.
 */
export function createScriptedBiqModel(): MockLanguageModelV3 {
  return new MockLanguageModelV3({
    provider: "biq-offline-script",
    modelId: "biq-scripted-policy-v1",
    doGenerate: async (options) => {
      const outcomes = readToolCallOutcomes(options.prompt);
      const brief = lastOutcome(outcomes, "biqMarketBrief");
      const supply = lastOutcome(outcomes, "biqStablecoinSupply");
      const risk = lastOutcome(outcomes, "biqEventRisk");

      if (!brief) {
        return modelResult(
          [
            { type: "text", text: "Cheapest first: I'll buy the $0.01 market brief to see what is moving and what is on the calendar." },
            { type: "tool-call", toolCallId: "call-brief-1", toolName: "biqMarketBrief", input: "{}" },
          ],
          "tool-calls",
        );
      }
      if (!brief.ok) {
        return modelResult(
          [{ type: "text", text: `I could not retrieve the market brief, so I stopped before buying anything else. Tool error: ${brief.error ?? "unknown error"}` }],
          "stop",
        );
      }
      if (!supply && !risk) {
        return modelResult(
          [
            {
              type: "text",
              text: "The brief flags high-importance events. I'll buy the $0.02 stablecoin snapshot for the Base supply question and the $0.05 event-risk calendar to check what is scheduled.",
            },
            { type: "tool-call", toolCallId: "call-stablecoins-1", toolName: "biqStablecoinSupply", input: "{}" },
            { type: "tool-call", toolCallId: "call-event-risk-1", toolName: "biqEventRisk", input: "{}" },
          ],
          "tool-calls",
        );
      }
      if (!supply) {
        return modelResult([{ type: "tool-call", toolCallId: "call-stablecoins-2", toolName: "biqStablecoinSupply", input: "{}" }], "tool-calls");
      }
      if (!risk) {
        return modelResult([{ type: "tool-call", toolCallId: "call-event-risk-2", toolName: "biqEventRisk", input: "{}" }], "tool-calls");
      }
      return modelResult([{ type: "text", text: buildFinalAnswer(outcomes) }], "stop");
    },
  });
}

export interface RunBiqAgentOptions {
  /** Offline scripted model or a real provider model. */
  model: LanguageModel;
  /** Tools from `createBiqTools(options)`; keep the default $0.05 per-call ceiling and payTo allowlist. */
  tools: BiqTools;
  prompt?: string;
  /** Maximum model turns (not tool calls); defaults to 6. */
  maxSteps?: number;
}

/**
 * Run the AI SDK tool loop: `generateText` + `stopWhen: stepCountIs(maxSteps)`.
 * Every model turn may call zero or more tools; tool results are fed back to
 * the model until it answers without tool calls or the step limit is hit.
 */
export async function runBiqAgent(options: RunBiqAgentOptions) {
  const { model, tools, prompt = BIQ_AGENT_PROMPT, maxSteps = 6 } = options;
  return generateText({ model, tools, prompt, stopWhen: stepCountIs(maxSteps) });
}
