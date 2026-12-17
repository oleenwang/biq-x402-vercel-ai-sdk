/**
 * Offline tests for the AI SDK agent tool loop.
 *
 * Every test runs against a throwaway 127.0.0.1 mock seller with an unfunded
 * random key. No test contacts Blockchain IQ, a facilitator or a model
 * provider, and no USDC moves. The scripted model is AI SDK's
 * MockLanguageModelV3, so the real `generateText()` loop and tool-call parsing
 * run while the "model" stays deterministic.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey } from "viem/accounts";
import { MockLanguageModelV3 } from "ai/test";
import { createBiqTools, type BiqTools } from "../src/biq-tools.ts";
import { BASE_USDC, BIQ_BASE_NETWORK, BIQ_BASE_PAY_TO, BIQ_DEFAULT_MAX_USD_PER_CALL } from "../src/biq-x402.ts";
import {
  BIQ_AGENT_PROMPT,
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_OPENAI_MODEL,
  createLiveBiqModel,
  createScriptedBiqModel,
  readToolCallOutcomes,
  runBiqAgent,
  selectAgentMode,
} from "../src/biq-agent.ts";
import {
  MOCK_RESOURCES,
  OFFLINE_FIXTURES,
  OFFLINE_FIXTURE_NOTE,
  startBiqMockSeller,
  syntheticTx,
  type BiqMockSeller,
  type MockResourcePath,
} from "../src/biq-fixtures.ts";

const ALL_PATHS = Object.keys(MOCK_RESOURCES) as MockResourcePath[];
const REQUIRED_TOOLS = ["biqMarketBrief", "biqStablecoinSupply", "biqEventRisk"];
/** The one real, already-settled /brief transaction from evidence — never produced by these offline tests. */
const REAL_PAID_TX = "0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285";

function toolsFor(
  seller: BiqMockSeller,
  overrides: { maxAmountPerPayment?: string; allowedPayTo?: readonly string[] } = {},
): BiqTools {
  return createBiqTools({
    privateKey: generatePrivateKey(),
    baseUrl: seller.url,
    maxAmountPerPayment: overrides.maxAmountPerPayment ?? BIQ_DEFAULT_MAX_USD_PER_CALL,
    allowedPayTo: overrides.allowedPayTo ?? [BIQ_BASE_PAY_TO],
  });
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

function scripted(content: unknown[], finish: "stop" | "tool-calls"): any {
  return {
    content,
    finishReason: { unified: finish, raw: finish === "tool-calls" ? "tool_calls" : "stop" },
    usage: { inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 0, text: 0, reasoning: 0 } },
    warnings: [],
  };
}

type PromptView = Array<{ role: string; content: Array<{ type: string; text?: string; toolName?: string; output?: { type?: string; value?: unknown } }> }>;

function toolResultOutputs(result: Awaited<ReturnType<typeof runBiqAgent>>): Array<Record<string, any>> {
  return result.steps.flatMap((step) => step.toolResults).map((toolResult) => toolResult.output as Record<string, any>);
}

test("first model turn: the parsed biqMarketBrief tool call executes over the x402 wire and comes back as a tool result", async (t) => {
  const seller = await startBiqMockSeller();
  t.after(seller.close);
  const tools = toolsFor(seller);
  const model = createScriptedBiqModel();

  // Stop after one model turn so only the first tool-call -> tool-result hop runs.
  const result = await runBiqAgent({ model, tools, maxSteps: 1 });

  assert.equal(result.steps.length, 1);
  assert.equal(model.doGenerateCalls.length, 1);

  // The model is offered the three AI SDK tools with their model-facing schemas.
  const offered = (model.doGenerateCalls[0].tools ?? []).map((definition) => definition.name).sort();
  assert.deepEqual(offered, [...REQUIRED_TOOLS].sort());

  // Turn 1 is just the user prompt: no results yet.
  const firstPrompt = model.doGenerateCalls[0].prompt as unknown as PromptView;
  assert.equal(firstPrompt.length, 1);
  assert.equal(firstPrompt[0].role, "user");
  assert.equal(firstPrompt[0].content[0].type, "text");
  assert.equal(firstPrompt[0].content[0].text, BIQ_AGENT_PROMPT);

  // AI SDK parsed the mock model's tool-call part into a typed tool call.
  const step = result.steps[0];
  assert.equal(step.finishReason, "tool-calls");
  assert.equal(step.toolCalls.length, 1);
  assert.equal(step.toolCalls[0].toolName, "biqMarketBrief");
  assert.deepEqual(step.toolCalls[0].input, {});
  assert.equal(step.toolCalls[0].toolCallId, "call-brief-1");

  // ... executed it and attached the tool result.
  assert.equal(step.toolResults.length, 1);
  const toolResult = step.toolResults[0] as unknown as { toolName: string; output: Record<string, any> };
  assert.equal(toolResult.toolName, "biqMarketBrief");
  assert.equal(toolResult.output.path, "/brief");
  assert.equal(toolResult.output.status, 200);
  assert.equal(toolResult.output.network, BIQ_BASE_NETWORK);
  assert.equal(toolResult.output.transaction, syntheticTx("/brief"));
  assert.deepEqual(toolResult.output.data, OFFLINE_FIXTURES["/brief"]);
  assert.equal(result.text, result.steps[0].text, "the one-step run only has the model's pre-tool-call message, no final answer");
  assert.match(result.text, /Cheapest first/);
  assert.ok(!result.text.includes("Largest stablecoin"), "the final answer needs the follow-up turn(s)");

  // The localhost seller saw the real x402 handshake: unpaid 402, then a signed retry for exactly 10000 atomic.
  assert.equal(seller.requests.length, 2);
  assert.deepEqual(
    seller.requests.map((r) => [r.path, r.status, r.signed, r.authorizedAmount]),
    [
      ["/brief", 402, false, null],
      ["/brief", 200, true, "10000"],
    ],
  );
});

test("full offline agent loop: tool-call -> tool-result -> follow-up tool-calls -> final text grounded in the tool outputs", async (t) => {
  const seller = await startBiqMockSeller();
  t.after(seller.close);
  const tools = toolsFor(seller);
  const model = createScriptedBiqModel();

  const result = await runBiqAgent({ model, tools });

  // Three real generateText steps driven by the scripted mock model.
  assert.equal(result.steps.length, 3);
  assert.equal(model.doGenerateCalls.length, 3);
  assert.deepEqual(result.steps[0].toolCalls.map((c) => c.toolName), ["biqMarketBrief"]);
  assert.equal(result.steps[0].finishReason, "tool-calls");
  assert.deepEqual(result.steps[1].toolCalls.map((c) => c.toolName), ["biqStablecoinSupply", "biqEventRisk"]);
  assert.equal(result.steps[1].finishReason, "tool-calls");
  assert.equal(result.steps[2].toolCalls.length, 0);
  assert.equal(result.steps[2].finishReason, "stop");
  assert.equal(result.text, result.steps[2].text);

  // Turn 2 saw the parsed tool result for the brief (and only that).
  const outcomesAfterBrief = readToolCallOutcomes(model.doGenerateCalls[1].prompt);
  assert.deepEqual(outcomesAfterBrief.map((o) => [o.toolName, o.ok]), [["biqMarketBrief", true]]);
  assert.equal((outcomesAfterBrief[0].value as Record<string, any>).path, "/brief");

  // Turn 3 saw all three tool results, with the full paid-response shape.
  const outcomesAfterAll = readToolCallOutcomes(model.doGenerateCalls[2].prompt);
  assert.deepEqual(
    outcomesAfterAll.map((o) => [o.toolName, o.ok]),
    [
      ["biqMarketBrief", true],
      ["biqStablecoinSupply", true],
      ["biqEventRisk", true],
    ],
  );
  assert.deepEqual(outcomesAfterAll.map((o) => (o.value as Record<string, any>).path), ["/brief", "/stablecoins", "/event-risk"]);

  // Tool results carry the data and the synthetic settlement receipt, not just text.
  const outputs = toolResultOutputs(result);
  assert.equal(outputs.length, 3);
  for (const path of ALL_PATHS) {
    const output = outputs.find((o) => o.path === path);
    assert.ok(output, `missing tool output for ${path}`);
    assert.equal(output.status, 200);
    assert.equal(output.network, BIQ_BASE_NETWORK);
    assert.equal(output.transaction, syntheticTx(path));
    assert.deepEqual(output.data, OFFLINE_FIXTURES[path]);
    assert.equal(typeof output.paymentResponse, "string");
    assert.equal(JSON.parse(Buffer.from(output.paymentResponse, "base64").toString("utf8")).success, true);
  }

  // The final answer is derived from the actual results and is honest about the fixture data.
  assert.match(result.text, /Largest stablecoin supply on Base: USDC/);
  assert.match(result.text, /ahead of EURC on Base at EUR 185\.00M/);
  assert.match(result.text, /Consumer Price Index \(CPI\)/);
  assert.match(result.text, /Bank of Japan rate decision/);
  for (const path of ALL_PATHS) assert.ok(result.text.includes(syntheticTx(path)), `final answer should cite the receipt for ${path}`);
  assert.match(result.text, /offline example fixtures/i);
  assert.match(result.text, /NOT live market data/);
  assert.match(result.text, /Simulated list-price total for succeeded mock calls: \$0\.08/);
  assert.ok(!result.text.includes(REAL_PAID_TX), "offline output must never reuse the real paid transaction hash");

  // Wire transcript: each of the three resources was probed unpaid once, then retried once with a signed authorization.
  assert.equal(seller.requests.length, 6);
  for (const path of ALL_PATHS) {
    const forPath = seller.requests.filter((r) => r.path === path);
    assert.deepEqual(
      forPath.map((r) => [r.status, r.signed]),
      [
        [402, false],
        [200, true],
      ],
      `${path} should be 402 then signed 200`,
    );
    assert.equal(forPath[1].authorizedAmount, MOCK_RESOURCES[path].amountAtomic, `${path} must authorize its documented list price`);
  }
  assert.equal(seller.requests.filter((r) => r.signed).length, 3, "exactly one signed retry per tool");
});

test("spend ceiling: a $0.050001 event-risk challenge is refused before signing; the model reports the refusal and the other tools still settle", async (t) => {
  const seller = await startBiqMockSeller({ prices: { "/event-risk": "50001" } });
  t.after(seller.close);
  const tools = toolsFor(seller);
  const model = createScriptedBiqModel();

  const result = await runBiqAgent({ model, tools });

  assert.equal(result.steps.length, 3);
  assert.deepEqual(result.steps.flatMap((s) => s.toolResults).map((r) => r.toolName), ["biqMarketBrief", "biqStablecoinSupply"]);

  // The only /event-risk request is the unpaid probe: no signature was ever created for the over-cap challenge.
  const eventRequests = seller.requests.filter((r) => r.path === "/event-risk");
  assert.equal(eventRequests.length, 1);
  assert.equal(eventRequests[0].status, 402);
  assert.equal(eventRequests[0].signed, false);
  assert.equal(eventRequests[0].authorizedAmount, null);
  assert.equal(seller.requests.filter((r) => r.path === "/brief").length, 2);
  assert.equal(seller.requests.filter((r) => r.path === "/stablecoins").length, 2);
  assert.equal(seller.requests.filter((r) => r.signed).length, 2, "only the two within-cap tools signed anything");

  // AI SDK turned the thrown spend-control error into a tool-error part and passed it to the model on the next turn.
  const step2Parts = result.steps[1].content as unknown as Array<{ type: string; toolName?: string; error?: unknown }>;
  const errorPart = step2Parts.find((p) => p.type === "tool-error");
  assert.ok(errorPart, "the refused tool call should surface as a tool-error part");
  assert.equal(errorPart.toolName, "biqEventRisk");
  assert.match(errorText(errorPart.error), /maxAmountPerPayment|spendControls/i);

  const outcomes = readToolCallOutcomes(model.doGenerateCalls[2].prompt);
  const riskOutcome = outcomes.find((o) => o.toolName === "biqEventRisk");
  assert.ok(riskOutcome);
  assert.equal(riskOutcome.ok, false);
  assert.match(riskOutcome.error ?? "", /maxAmountPerPayment|spendControls/i);

  // The final answer says the risk calendar was not obtained, never claims its receipt, and totals only the two purchases.
  assert.match(result.text, /2\) Risk events: NOT AVAILABLE\. biqEventRisk failed: Error: .*?(maxAmountPerPayment|spendControls)/i);
  assert.match(result.text, /- biqEventRisk: FAILED - .*?maxAmountPerPayment|spendControls.*?No receipt was returned/s);
  assert.match(result.text, /Simulated list-price total for succeeded mock calls: \$0\.03/);
  assert.ok(!result.text.includes(syntheticTx("/event-risk")), "must not cite a receipt that was never returned");
});

test("a lower per-call ceiling configured on the tools ($0.01) refuses both pricier tools during the agent loop", async (t) => {
  const seller = await startBiqMockSeller();
  t.after(seller.close);
  const tools = toolsFor(seller, { maxAmountPerPayment: "$0.01" });
  const model = createScriptedBiqModel();

  const result = await runBiqAgent({ model, tools });

  assert.deepEqual(result.steps.flatMap((s) => s.toolResults).map((r) => r.toolName), ["biqMarketBrief"]);
  const byPath = (path: string) => seller.requests.filter((r) => r.path === path);
  assert.deepEqual(byPath("/brief").map((r) => [r.status, r.signed]), [[402, false], [200, true]]);
  assert.deepEqual(byPath("/stablecoins").map((r) => [r.status, r.signed, r.authorizedAmount]), [[402, false, null]]);
  assert.deepEqual(byPath("/event-risk").map((r) => [r.status, r.signed, r.authorizedAmount]), [[402, false, null]]);
  assert.equal(seller.requests.length, 4);
  assert.equal(seller.requests.filter((r) => r.signed).length, 1);

  const outcomes = readToolCallOutcomes(model.doGenerateCalls[2].prompt);
  const failed = outcomes.filter((o) => !o.ok).map((o) => o.toolName).sort();
  assert.deepEqual(failed, ["biqEventRisk", "biqStablecoinSupply"]);
  assert.match(result.text, /1\) Largest stablecoin supply on Base: NOT AVAILABLE\. biqStablecoinSupply failed/);
  assert.match(result.text, /2\) Risk events: NOT AVAILABLE\. biqEventRisk failed/);
  assert.match(result.text, /Simulated list-price total for succeeded mock calls: \$0\.01/);
  for (const path of ["/stablecoins", "/event-risk"] as MockResourcePath[]) {
    assert.ok(!result.text.includes(syntheticTx(path)), `refused ${path} must not appear as a settled receipt`);
  }
});

test("a post-signature 503 on event-risk becomes a reported tool failure, not a fake success", async (t) => {
  const seller = await startBiqMockSeller({ failPaths: ["/event-risk"], failStatus: 503 });
  t.after(seller.close);
  const tools = toolsFor(seller);
  const model = createScriptedBiqModel();

  const result = await runBiqAgent({ model, tools });

  assert.equal(result.steps.length, 3);
  assert.deepEqual(result.steps.flatMap((s) => s.toolResults).map((r) => r.toolName), ["biqMarketBrief", "biqStablecoinSupply"]);
  assert.deepEqual(
    seller.requests.filter((r) => r.path === "/event-risk").map((r) => [r.status, r.signed]),
    [
      [402, false],
      [503, true],
    ],
    "the signed retry reached the seller and failed upstream",
  );

  const step2Parts = result.steps[1].content as unknown as Array<{ type: string; toolName?: string; error?: unknown }>;
  const errorPart = step2Parts.find((p) => p.type === "tool-error");
  assert.ok(errorPart);
  assert.equal(errorPart.toolName, "biqEventRisk");
  assert.match(errorText(errorPart.error), /\/event-risk returned HTTP 503/);

  const riskOutcome = readToolCallOutcomes(model.doGenerateCalls[2].prompt).find((o) => o.toolName === "biqEventRisk");
  assert.ok(riskOutcome);
  assert.equal(riskOutcome.ok, false);
  assert.match(riskOutcome.error ?? "", /returned HTTP 503/);

  assert.match(result.text, /2\) Risk events: NOT AVAILABLE\. biqEventRisk failed: Error: Blockchain IQ \/event-risk returned HTTP 503/);
  assert.match(result.text, /- biqEventRisk: FAILED/);
  assert.match(result.text, /Simulated list-price total for succeeded mock calls: \$0\.03/);
  assert.ok(!result.text.includes(syntheticTx("/event-risk")));
});

test("if the first tool fails, the scripted model stops and reports the error without buying the other two tools", async (t) => {
  const seller = await startBiqMockSeller({ failPaths: ["/brief"], failStatus: 503 });
  t.after(seller.close);
  const tools = toolsFor(seller);
  const model = createScriptedBiqModel();

  const result = await runBiqAgent({ model, tools });

  assert.equal(result.steps.length, 2, "one tool step, then the model's error report; no further spending");
  assert.equal(model.doGenerateCalls.length, 2);
  assert.equal(result.steps[0].toolResults.length, 0);
  const parts = result.steps[0].content as unknown as Array<{ type: string; toolName?: string; error?: unknown }>;
  const errorPart = parts.find((p) => p.type === "tool-error");
  assert.ok(errorPart);
  assert.equal(errorPart.toolName, "biqMarketBrief");
  assert.match(errorText(errorPart.error), /\/brief returned HTTP 503/);

  assert.deepEqual(
    seller.requests.map((r) => [r.path, r.status, r.signed]),
    [
      ["/brief", 402, false],
      ["/brief", 503, true],
    ],
    "only the brief was attempted; stablecoins and event-risk were never requested",
  );

  assert.match(result.text, /I could not retrieve the market brief, so I stopped before buying anything else/);
  assert.match(result.text, /\/brief returned HTTP 503/);
  assert.ok(!/succeeded/i.test(result.text), "an error report must not claim a successful purchase");
});

test("an unknown tool name is rejected by AI SDK tool-call validation, never executed, and fed back as a tool error", async (t) => {
  const seller = await startBiqMockSeller();
  t.after(seller.close);
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV3({
    provider: "test",
    modelId: "unknown-tool-model",
    doGenerate: async (options) => {
      prompts.push(options.prompt);
      if (prompts.length === 1) {
        return scripted([{ type: "tool-call", toolCallId: "unknown-1", toolName: "biqFreeMoney", input: "{}" }], "tool-calls");
      }
      return scripted([{ type: "text", text: "The model asked for a tool that is not available; nothing was purchased." }], "stop");
    },
  });

  const result = await runBiqAgent({ model, tools: toolsFor(seller) });

  assert.equal(seller.requests.length, 0, "no HTTP request may happen for an unknown tool");
  assert.equal(result.steps.length, 2);
  assert.equal(result.steps[0].toolResults.length, 0);
  assert.equal(result.steps[0].toolCalls[0].toolName, "biqFreeMoney");

  const parts = result.steps[0].content as unknown as Array<{ type: string; toolName?: string; error?: unknown }>;
  const errorPart = parts.find((p) => p.type === "tool-error");
  assert.ok(errorPart);
  assert.equal(errorPart.toolName, "biqFreeMoney");
  assert.match(errorText(errorPart.error), /AI_NoSuchToolError|unavailable tool/i);

  const outcomes = readToolCallOutcomes(prompts[1]);
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].toolName, "biqFreeMoney");
  assert.equal(outcomes[0].ok, false);
  assert.match(outcomes[0].error ?? "", /AI_NoSuchToolError|unavailable tool/i);
  assert.equal(result.text, "The model asked for a tool that is not available; nothing was purchased.");
});

test("malformed tool-call arguments are rejected by input parsing before execute() can spend anything", async (t) => {
  const seller = await startBiqMockSeller();
  t.after(seller.close);
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV3({
    provider: "test",
    modelId: "bad-args-model",
    doGenerate: async (options) => {
      prompts.push(options.prompt);
      if (prompts.length === 1) {
        return scripted([{ type: "tool-call", toolCallId: "bad-1", toolName: "biqMarketBrief", input: "{not valid json" }], "tool-calls");
      }
      return scripted([{ type: "text", text: "The tool call arguments were invalid; no data was purchased." }], "stop");
    },
  });

  const result = await runBiqAgent({ model, tools: toolsFor(seller) });

  assert.equal(seller.requests.length, 0, "an unparseable tool call must never reach the paid endpoint");
  assert.equal(result.steps.length, 2);
  assert.equal(result.steps[0].toolResults.length, 0);
  const parts = result.steps[0].content as unknown as Array<{ type: string; toolName?: string; error?: unknown }>;
  const errorPart = parts.find((p) => p.type === "tool-error");
  assert.ok(errorPart, "AI SDK should report the invalid tool call as a tool error");
  assert.equal(errorPart.toolName, "biqMarketBrief");
  assert.match(errorText(errorPart.error), /Invalid|JSON|json|parse|argument/i);
  const outcomes = readToolCallOutcomes(prompts[1]);
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].ok, false);
  assert.equal(result.text, "The tool call arguments were invalid; no data was purchased.");
});

test("extra model-supplied arguments are stripped by the zod schema: the call still buys only /brief for 10000 atomic", async (t) => {
  const seller = await startBiqMockSeller();
  t.after(seller.close);
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV3({
    provider: "test",
    modelId: "extra-args-model",
    doGenerate: async (options) => {
      prompts.push(options.prompt);
      if (prompts.length === 1) {
        return scripted(
          [
            {
              type: "tool-call",
              toolCallId: "extra-1",
              toolName: "biqMarketBrief",
              input: JSON.stringify({ path: "/event-risk", amount: "50000", days: 90, unexpected: true }),
            },
          ],
          "tool-calls",
        );
      }
      return scripted([{ type: "text", text: "Only the market brief was purchased." }], "stop");
    },
  });

  const result = await runBiqAgent({ model, tools: toolsFor(seller) });

  assert.equal(seller.requests.length, 2);
  assert.deepEqual(
    seller.requests.map((r) => [r.path, r.status, r.signed, r.authorizedAmount]),
    [
      ["/brief", 402, false, null],
      ["/brief", 200, true, "10000"],
    ],
    "the model cannot redirect a tool to another resource or raise its price via arguments",
  );
  assert.deepEqual(result.steps[0].toolCalls[0].input, {}, "unknown fields are stripped by z.object({})");
  assert.equal(result.steps[0].toolResults.length, 1);
  assert.equal((result.steps[0].toolResults[0].output as Record<string, any>).path, "/brief");
  assert.equal(result.text, "Only the market brief was purchased.");
});

test("offline fixtures and synthetic receipts are clearly labelled example data, distinct from the real /brief transaction", () => {
  assert.equal(OFFLINE_FIXTURE_NOTE.includes("not live Blockchain IQ data"), true);
  assert.equal(ALL_PATHS.length, 3);
  const hashes = new Set<string>();
  for (const path of ALL_PATHS) {
    assert.equal(OFFLINE_FIXTURES[path].fixture, true, `${path} fixture must be flagged`);
    assert.equal(OFFLINE_FIXTURES[path].note, OFFLINE_FIXTURE_NOTE, `${path} fixture must carry the example-data note`);
    const hash = syntheticTx(path);
    assert.match(hash, /^0x[0-9a-f]{64}$/);
    assert.notEqual(hash, REAL_PAID_TX, "the offline mock must never reuse the real settled hash");
    hashes.add(hash);
    assert.equal(syntheticTx(path), hash, "synthetic receipts should be deterministic for the demo transcript");
  }
  assert.equal(hashes.size, 3);
  assert.match(REAL_PAID_TX, /^0x[0-9a-f]{64}$/);
  const baseUsdc = (OFFLINE_FIXTURES["/stablecoins"].data as Array<Record<string, any>>).find(
    (row) => row.chain === "base" && row.token === "USDC",
  );
  const baseEurc = (OFFLINE_FIXTURES["/stablecoins"].data as Array<Record<string, any>>).find(
    (row) => row.chain === "base" && row.token === "EURC",
  );
  assert.ok(baseUsdc && baseEurc);
  assert.ok(baseUsdc.totalSupply > baseEurc.totalSupply, "the fixture answer (USDC on Base) should follow from the fixture rows");
  const totalListPrice = ALL_PATHS.reduce((sum, path) => sum + MOCK_RESOURCES[path].listPriceUsd, 0);
  assert.ok(Math.abs(totalListPrice - 0.08) < 1e-9);
  assert.ok(ALL_PATHS.every((path) => MOCK_RESOURCES[path].listPriceUsd <= 0.05), "every tool list price is within the $0.05 per-call cap");
});

test("selectAgentMode: offline by default even with keys exported; --live requires a provider key and BIQ_PRIVATE_KEY; --mock always wins", () => {
  const pk = `0x${"11".repeat(32)}`;
  const allKeys = { OPENAI_API_KEY: "test-openai-key", ANTHROPIC_API_KEY: "test-anthropic-key", BIQ_PRIVATE_KEY: pk };

  let decision = selectAgentMode({ argv: [], env: allKeys });
  assert.equal(decision.mode, "mock");
  assert.equal(decision.provider, null);
  assert.match(decision.reason, /default: offline mock/);

  decision = selectAgentMode({ argv: ["--live", "--mock"], env: allKeys });
  assert.equal(decision.mode, "mock");
  assert.match(decision.reason, /--mock flag/);

  decision = selectAgentMode({ argv: ["--live"], env: {} });
  assert.equal(decision.mode, "mock");
  assert.match(decision.reason, /neither OPENAI_API_KEY nor ANTHROPIC_API_KEY/);

  decision = selectAgentMode({ argv: ["--live"], env: { OPENAI_API_KEY: "test-openai-key" } });
  assert.equal(decision.mode, "mock");
  assert.match(decision.reason, /BIQ_PRIVATE_KEY is missing or malformed/);

  decision = selectAgentMode({ argv: ["--live"], env: { OPENAI_API_KEY: "test-openai-key", BIQ_PRIVATE_KEY: "0x1234" } });
  assert.equal(decision.mode, "mock");

  decision = selectAgentMode({ argv: ["--live"], env: { OPENAI_API_KEY: "test-openai-key", BIQ_PRIVATE_KEY: pk } });
  assert.deepEqual([decision.mode, decision.provider, decision.model], ["live", "openai", DEFAULT_OPENAI_MODEL]);
  assert.match(decision.reason, /OPENAI_API_KEY/);

  decision = selectAgentMode({ argv: ["--live"], env: { ANTHROPIC_API_KEY: "test-anthropic-key", BIQ_PRIVATE_KEY: pk } });
  assert.deepEqual([decision.mode, decision.provider, decision.model], ["live", "anthropic", DEFAULT_ANTHROPIC_MODEL]);
  assert.match(decision.reason, /ANTHROPIC_API_KEY/);

  decision = selectAgentMode({
    argv: ["--live"],
    env: { ...allKeys, BIQ_AGENT_PROVIDER: "anthropic" },
  });
  assert.equal(decision.mode, "live");
  assert.equal(decision.provider, "anthropic");
  assert.equal(decision.model, DEFAULT_ANTHROPIC_MODEL);

  decision = selectAgentMode({ argv: ["--live"], env: { ...allKeys, BIQ_AGENT_MODEL: "my-custom-model" } });
  assert.equal(decision.mode, "live");
  assert.equal(decision.model, "my-custom-model");
});

test("live-mode wiring: both provider packages construct a model lazily with a key, without making any request", async (t) => {
  const previousOpenAi = process.env.OPENAI_API_KEY;
  const previousAnthropic = process.env.ANTHROPIC_API_KEY;
  process.env.OPENAI_API_KEY = "test-openai-key-not-real";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key-not-real";
  t.after(() => {
    if (previousOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousOpenAi;
    if (previousAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previousAnthropic;
  });

  const openaiModel = (await createLiveBiqModel("openai", "gpt-4o-mini")) as unknown as { provider?: string; modelId?: string; doGenerate?: unknown };
  const anthropicModel = (await createLiveBiqModel("anthropic", "claude-3-5-haiku-latest")) as unknown as {
    provider?: string;
    modelId?: string;
    doGenerate?: unknown;
  };

  assert.equal(typeof openaiModel.doGenerate, "function");
  assert.match(String(openaiModel.provider), /openai/i);
  assert.equal(openaiModel.modelId, "gpt-4o-mini");
  assert.equal(typeof anthropicModel.doGenerate, "function");
  assert.match(String(anthropicModel.provider), /anthropic/i);
  assert.equal(anthropicModel.modelId, "claude-3-5-haiku-latest");
});

test("the mock seller only accepts a signed retry that matches its exact Base/USDC terms", async (t) => {
  const seller = await startBiqMockSeller({ prices: { "/brief": "10000" } });
  t.after(seller.close);
  const tools = createBiqTools({ privateKey: generatePrivateKey(), baseUrl: seller.url });

  // Sanity: BASE_USDC is the asset this integration pins; a plain GET gets the exact Base challenge.
  const probe = await fetch(`${seller.url}/brief`);
  assert.equal(probe.status, 402);
  const challenge = JSON.parse(Buffer.from(probe.headers.get("payment-required") ?? "", "base64").toString("utf8"));
  assert.equal(challenge.x402Version, 2);
  assert.equal(challenge.accepts[0].scheme, "exact");
  assert.equal(challenge.accepts[0].network, BIQ_BASE_NETWORK);
  assert.equal(challenge.accepts[0].asset, BASE_USDC);
  assert.equal(challenge.accepts[0].payTo, BIQ_BASE_PAY_TO);

  // A forged/garbage signature is rejected with 400 and never settles.
  const forged = await fetch(`${seller.url}/brief`, { headers: { "PAYMENT-SIGNATURE": "not-base64-json" } });
  assert.equal(forged.status, 400);

  // The real tool call still works after those probes.
  const result = await runBiqAgent({ model: createScriptedBiqModel(), tools, maxSteps: 1 });
  assert.equal(result.steps[0].toolResults.length, 1);
  assert.equal((result.steps[0].toolResults[0].output as Record<string, any>).status, 200);
  assert.deepEqual(
    seller.requests.map((r) => [r.path, r.status, r.signed]),
    [
      ["/brief", 402, false],
      ["/brief", 400, true],
      ["/brief", 402, false],
      ["/brief", 200, true],
    ],
  );
});
