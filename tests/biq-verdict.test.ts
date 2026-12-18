/**
 * Offline tests for the grounded brief verdict.
 *
 * No network, no x402 payment, no funded wallet and no model provider. The
 * tests use the repository's labelled example fixtures, the real captured
 * `/brief` payload already committed in `evidence/paid-call-output.txt`, and
 * synthetic payloads built in memory. The demo script is spawned with
 * BIQ_PRIVATE_KEY removed from the environment.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_FIXTURES } from "../src/biq-fixtures.ts";
import {
  BRIEF_DEFENSIVE_THRESHOLD,
  BRIEF_FLAG_PENALTY,
  BRIEF_IMPORTANCE_2_PENALTY,
  BRIEF_IMPORTANCE_3_PENALTY,
  BRIEF_MOMENTUM_WEIGHT,
  BRIEF_RISK_ON_THRESHOLD,
  BRIEF_RISK_PENALTY_CAP,
  BRIEF_RISK_WEIGHT,
  BiqVerdictError,
  BiqVerdictGroundingError,
  assertBriefGrounding,
  computeBriefVerdict,
  groundedBriefVerdict,
  renderBriefConclusion,
  resolveBriefField,
  verifyBriefGrounding,
  type BriefVerdict,
} from "../src/biq-verdict.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const DEMO_SCRIPT = fileURLToPath(new URL("../scripts/verdict-demo.ts", import.meta.url));
const REAL_PAID_EVIDENCE = fileURLToPath(new URL("../evidence/paid-call-output.txt", import.meta.url));

/** The one real, already-settled /brief transaction from evidence — never produced by these offline tests. */
const REAL_PAID_TX = "0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285";

function loadRecordedToolResponse(): Record<string, any> {
  const text = readFileSync(REAL_PAID_EVIDENCE, "utf8");
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, any>;
}

const REAL_RECORD = loadRecordedToolResponse();
const REAL_BRIEF = REAL_RECORD.data as Record<string, any>;
const FIXTURE_BRIEF = OFFLINE_FIXTURES["/brief"];

function runDemo(args: string[] = []) {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.BIQ_PRIVATE_KEY;
  delete env.OPENAI_API_KEY;
  delete env.ANTHROPIC_API_KEY;
  return spawnSync(process.execPath, [DEMO_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env,
    timeout: 30000,
  });
}

test("fixture verdict: DEFENSIVE with exact computed components, confidence 1 and no data gaps", () => {
  const verdict = computeBriefVerdict(FIXTURE_BRIEF);
  assert.equal(verdict.asset, "brief");
  assert.equal(verdict.verdict, "DEFENSIVE");
  assert.equal(verdict.score, -38.44);
  assert.equal(verdict.confidence, 1);
  assert.deepEqual(verdict.components, { momentum: -5.29, riskPenalty: 100, stability: 0 });
  assert.deepEqual(verdict.weights, { momentum: BRIEF_MOMENTUM_WEIGHT, risk: BRIEF_RISK_WEIGHT });
  assert.deepEqual(verdict.thresholds, { riskOn: BRIEF_RISK_ON_THRESHOLD, defensive: BRIEF_DEFENSIVE_THRESHOLD });
  assert.equal(verdict.asOf, "2026-12-17T03:00:00.000Z");
  assert.deepEqual(verdict.dataGaps, []);
  assert.equal(verdict.coins.length, 4);
  assert.deepEqual(
    verdict.coins.map((coin) => coin.symbol),
    ["BTC", "ETH", "SOL", "XRP"],
  );
  assert.equal(verdict.evidence.length, 8);
  assert.equal(verdict.risks.length, 4);
  assert.match(verdict.text, /^Brief verdict: DEFENSIVE\./);
  assert.match(verdict.text, /BTC moved 2\.12% over 30d/);
  assert.match(verdict.text, /SOL moved 6\.9% over 30d/);
  assert.match(verdict.text, /"ECB rate decision" \(importance 3\)/);
});

test("fixture grounding: every evidence path, quote and conclusion line resolves in the paid brief", () => {
  const verdict = groundedBriefVerdict(FIXTURE_BRIEF);
  assert.deepEqual(verifyBriefGrounding(FIXTURE_BRIEF, verdict), []);
  assert.equal(verdict.text, renderBriefConclusion(verdict));

  // Independent re-check: each cited field resolves to the claimed value and
  // each sentence contains only that cited value as a number.
  for (const item of verdict.evidence) {
    const resolved = resolveBriefField(FIXTURE_BRIEF, item.field);
    assert.equal(resolved.found, true, `${item.field} must resolve`);
    assert.equal(resolved.value, item.value, `${item.field} must equal the cited value`);
    assert.ok(item.field.startsWith("data.coins["), `${item.field} should point at a coin change`);
    const numbers = (item.say ?? "").match(/(?<![\w.])(-?\d+(?:\.\d+)?)(?![\w.])/g) ?? [];
    assert.ok(numbers.length > 0, `${item.say} must name its number`);
    for (const token of numbers) assert.equal(Number(token), item.value, `${item.say} only cites its own value`);
  }

  // Each risk quote is verbatim in the payload; each event importance is too.
  const serialized = JSON.stringify(FIXTURE_BRIEF);
  for (const item of verdict.risks) {
    assert.equal(item.kind, "quote");
    assert.equal(typeof item.value, "string");
    assert.equal(item.value, item.text);
    assert.ok(serialized.includes(item.text as string), `${item.text} must appear verbatim`);
    if (item.importanceField) {
      const resolved = resolveBriefField(FIXTURE_BRIEF, item.importanceField);
      assert.equal(resolved.found, true);
      assert.equal(resolved.value, item.importance);
    }
  }
});

test("real captured paid /brief payload (tx 0xc462…b68285) yields DEFENSIVE with grounding OK", () => {
  assert.equal(REAL_RECORD.path, "/brief");
  assert.equal(REAL_RECORD.status, 200);
  assert.equal(REAL_RECORD.network, "eip155:8453");
  assert.equal(REAL_RECORD.transaction, REAL_PAID_TX);

  const verdict = groundedBriefVerdict(REAL_BRIEF);
  assert.equal(verdict.verdict, "DEFENSIVE");
  assert.equal(verdict.score, -94.91);
  assert.equal(verdict.confidence, 1);
  assert.deepEqual(verdict.components, { momentum: -92.17, riskPenalty: 100, stability: 0 });
  assert.deepEqual(verdict.dataGaps, []);
  assert.equal(verdict.asOf, "2026-12-16T15:41:01.953Z");
  assert.equal(verdict.evidence.length, 8);
  assert.equal(verdict.risks.length, 5);
  assert.deepEqual(verifyBriefGrounding(REAL_BRIEF, verdict), []);
  assert.match(verdict.text, /BTC moved -34\.00725155548876% over 30d/);
  assert.match(verdict.text, /"US retail sales" \(importance 2\)/);
  assert.match(verdict.text, /"Bank of Japan rate decision" \(importance 3\)/);
});

test("grounding rejects a tampered value, an invented number, a cross-payload number, a changed quote, a moved importance and a rewritten conclusion", () => {
  const verdict = groundedBriefVerdict(FIXTURE_BRIEF);

  // 1. Claimed value changed in the verdict but not in the payload.
  const valueTamper = structuredClone(verdict);
  valueTamper.evidence[0].value = 999.99;
  valueTamper.text = renderBriefConclusion(valueTamper);
  const valueProblems = verifyBriefGrounding(FIXTURE_BRIEF, valueTamper);
  assert.ok(valueProblems.some((problem) => /claims 999\.99 but the paid payload has 2\.12/.test(problem)), valueProblems.join("\n"));

  // 2. A completely invented number in an evidence sentence.
  const numberTamper = structuredClone(verdict);
  numberTamper.evidence[0].say = "BTC moved 123.45% over 30d";
  numberTamper.text = renderBriefConclusion(numberTamper);
  const numberProblems = verifyBriefGrounding(FIXTURE_BRIEF, numberTamper);
  assert.ok(numberProblems.some((problem) => /number 123\.45/.test(problem)), numberProblems.join("\n"));

  // 3. A real payload number substituted from another field is still refused:
  //    the sentence must cite the value at its own named field.
  const crossTamper = structuredClone(verdict);
  crossTamper.evidence[0].say = "BTC moved 6.9% over 30d"; // 6.9 is SOL's change30d, not BTC's 2.12
  crossTamper.text = renderBriefConclusion(crossTamper);
  const crossProblems = verifyBriefGrounding(FIXTURE_BRIEF, crossTamper);
  assert.ok(crossProblems.some((problem) => /not the cited value/.test(problem)), crossProblems.join("\n"));

  // 4. Quote changed so it no longer appears verbatim in the payload.
  const quoteTamper = structuredClone(verdict);
  quoteTamper.risks[0].text = "invented risk flag not in the brief";
  quoteTamper.text = renderBriefConclusion(quoteTamper);
  const quoteProblems = verifyBriefGrounding(FIXTURE_BRIEF, quoteTamper);
  assert.ok(quoteProblems.some((problem) => /not verbatim/.test(problem)), quoteProblems.join("\n"));

  // 5. Event importance moved to a different value than the payload field.
  const importanceTamper = structuredClone(verdict);
  const eventRisk = importanceTamper.risks.find((item) => item.importanceField)!;
  eventRisk.importance = 2;
  importanceTamper.text = renderBriefConclusion(importanceTamper);
  const importanceProblems = verifyBriefGrounding(FIXTURE_BRIEF, importanceTamper);
  assert.ok(importanceProblems.some((problem) => /claims importance 2 but the paid payload has 3/.test(problem)), importanceProblems.join("\n"));

  // 6. Conclusion rewritten without touching the verified items.
  const textTamper = structuredClone(verdict);
  textTamper.text = `${textTamper.text}\n- BTC moved 999.99% over 30d`;
  const textProblems = verifyBriefGrounding(FIXTURE_BRIEF, textTamper);
  assert.ok(textProblems.some((problem) => /does not equal the verified conclusion/.test(problem)), textProblems.join("\n"));

  // 7. Citing an unpaid source is refused before any value comparison.
  const sourceTamper = structuredClone(verdict) as any;
  sourceTamper.evidence[0].source = "market-cap";
  const sourceProblems = verifyBriefGrounding(FIXTURE_BRIEF, sourceTamper);
  assert.ok(sourceProblems.some((problem) => /only the paid "brief" payload may be cited/.test(problem)), sourceProblems.join("\n"));
});

test("grounding rejects a payload that is missing a cited field or string, and assertBriefGrounding throws with all problems", () => {
  const verdict = groundedBriefVerdict(FIXTURE_BRIEF);

  const missingCoin = structuredClone(FIXTURE_BRIEF) as Record<string, any>;
  delete missingCoin.data.coins[0].change30d;
  const coinProblems = verifyBriefGrounding(missingCoin, verdict);
  assert.ok(coinProblems.some((problem) => /brief\.data\.coins\[0\]\.change30d: path not found/.test(problem)), coinProblems.join("\n"));

  const missingFlag = structuredClone(FIXTURE_BRIEF) as Record<string, any>;
  missingFlag.data.flags = ["a different flag"];
  const flagProblems = verifyBriefGrounding(missingFlag, verdict);
  assert.ok(flagProblems.some((problem) => /claims .* but the paid payload has .*a different flag/.test(problem)), flagProblems.join("\n"));
  assert.ok(flagProblems.some((problem) => /not verbatim/.test(problem)), flagProblems.join("\n"));

  const missingAsOf = structuredClone(FIXTURE_BRIEF) as Record<string, any>;
  delete missingAsOf.data.asOf;
  const asOfProblems = verifyBriefGrounding(missingAsOf, verdict);
  assert.ok(asOfProblems.some((problem) => /verdict asOf .* does not match the paid payload/.test(problem)), asOfProblems.join("\n"));

  const tampered = structuredClone(verdict);
  tampered.evidence[0].value = 999.99;
  assert.throws(
    () => assertBriefGrounding(FIXTURE_BRIEF, tampered),
    (error: unknown) => {
      assert.ok(error instanceof BiqVerdictGroundingError);
      assert.ok(error.problems.length >= 1);
      assert.match(error.message, /brief verdict grounding FAILED/);
      return true;
    },
  );
});

test("unusable payloads are refused; an empty brief yields NEUTRAL with data gaps, not invented citations", () => {
  for (const bad of [null, undefined, "brief", 42, [], {}, { data: null }, { data: "brief" }]) {
    assert.throws(
      () => computeBriefVerdict(bad),
      (error: unknown) => error instanceof BiqVerdictError && /must be an object with a `data` object/.test(error.message),
      `payload ${JSON.stringify(bad)} must be refused`,
    );
  }

  const emptyPayload = { source: "test", data: {} };
  const empty = groundedBriefVerdict(emptyPayload);
  assert.equal(empty.verdict, "NEUTRAL");
  assert.equal(empty.score, 0);
  assert.equal(empty.confidence, 0.4);
  assert.deepEqual(empty.evidence, []);
  assert.deepEqual(empty.risks, []);
  assert.ok(empty.dataGaps.length >= 4, empty.dataGaps.join("; "));
  assert.equal(empty.asOf, null);
  assert.doesNotMatch(empty.text, /\d/);
  assert.deepEqual(verifyBriefGrounding(emptyPayload, empty), []);
});

test("malformed rows are recorded as data gaps and skipped, never coerced into claims", () => {
  const payload = {
    source: "test",
    data: {
      asOf: "2026-12-17T00:00:00.000Z",
      coins: [null, { symbol: "sol", change7d: 2, change30d: "not-a-number" }, "bad-row"],
      flags: [42, "valid flag text"],
      events: [{ importance: 3, title: "" }, { importance: 1, title: "minor event is ignored" }],
    },
  };
  const verdict = groundedBriefVerdict(payload);
  assert.equal(verdict.coins.length, 1);
  assert.equal(verdict.coins[0].symbol, "SOL");
  assert.equal(verdict.coins[0].change7d, 2);
  assert.equal(verdict.coins[0].change30d, null);
  assert.equal(verdict.evidence.length, 1);
  assert.equal(verdict.evidence[0].field, "data.coins[1].change7d");
  assert.equal(verdict.risks.length, 1);
  assert.equal(verdict.risks[0].field, "data.flags[1]");
  assert.equal(verdict.risks[0].text, "valid flag text");
  // Penalties: one flag only; the untitled importance-3 event is a gap, not a quote.
  assert.equal(verdict.components.riskPenalty, BRIEF_FLAG_PENALTY);
  assert.ok(verdict.dataGaps.some((gap) => /data\.coins\[0\] is not an object/.test(gap)), verdict.dataGaps.join("; "));
  assert.ok(verdict.dataGaps.some((gap) => /data\.coins\[2\] is not an object/.test(gap)), verdict.dataGaps.join("; "));
  assert.ok(verdict.dataGaps.some((gap) => /data\.flags\[0\] is not a non-empty string/.test(gap)), verdict.dataGaps.join("; "));
  assert.ok(verdict.dataGaps.some((gap) => /data\.events\[0\] has no title/.test(gap)), verdict.dataGaps.join("; "));
  assert.ok(verdict.confidence < 1);
  assert.deepEqual(verifyBriefGrounding(payload, verdict), []);
});

test("scoring rules: 30d/7d momentum, flag and event penalties, thresholds, cap and neutrality without momentum", () => {
  const base = {
    source: "test",
    data: { asOf: "2026-12-17T00:00:00.000Z", coins: [{ symbol: "AAA", change30d: 30, change7d: 14 }], events: [], flags: [] },
  };
  const strong = groundedBriefVerdict(base);
  assert.equal(strong.components.momentum, 100);
  assert.equal(strong.components.riskPenalty, 0);
  assert.equal(strong.components.stability, 100);
  assert.equal(strong.score, 65);
  assert.equal(strong.verdict, "RISK-ON");
  assert.equal(strong.confidence, 1);

  const flat = groundedBriefVerdict({
    source: "test",
    data: { asOf: "2026-12-17T00:00:00.000Z", coins: [{ symbol: "AAA", change30d: 0, change7d: 0 }], events: [], flags: [] },
  });
  assert.equal(flat.components.momentum, 0);
  assert.equal(flat.score, 0);
  assert.equal(flat.verdict, "NEUTRAL");

  // Flag (20) + importance-3 event (35) = 55 penalty -> 65*0 - 35*55 = -19.25 -> DEFENSIVE.
  const riskHeavyPayload = {
    source: "test",
    data: {
      asOf: "2026-12-17T00:00:00.000Z",
      coins: [{ symbol: "AAA", change30d: 0, change7d: 0 }],
      flags: ["risk flag"],
      events: [{ importance: 3, title: "big event" }],
    },
  };
  const riskHeavy = groundedBriefVerdict(riskHeavyPayload);
  assert.equal(riskHeavy.components.riskPenalty, BRIEF_FLAG_PENALTY + BRIEF_IMPORTANCE_3_PENALTY);
  assert.equal(riskHeavy.score, -19.25);
  assert.equal(riskHeavy.verdict, "DEFENSIVE");
  assert.equal(riskHeavy.risks.length, 2);
  assert.deepEqual(verifyBriefGrounding(riskHeavyPayload, riskHeavy), []);

  // Importance-2 events are quoted and penalised 15 each; importance-1 events are ignored.
  const mixedRiskPayload = {
    source: "test",
    data: {
      asOf: "2026-12-17T00:00:00.000Z",
      coins: [{ symbol: "AAA", change30d: 0, change7d: 0 }],
      flags: ["flag"],
      events: [
        { importance: 1, title: "minor event ignored" },
        { importance: 2, title: "medium event quoted" },
        { importance: 3, title: "big event quoted" },
      ],
    },
  };
  const mixedRisk = groundedBriefVerdict(mixedRiskPayload);
  assert.deepEqual(
    mixedRisk.risks.map((item) => item.text),
    ["flag", "medium event quoted", "big event quoted"],
  );
  assert.equal(
    mixedRisk.components.riskPenalty,
    BRIEF_FLAG_PENALTY + BRIEF_IMPORTANCE_2_PENALTY + BRIEF_IMPORTANCE_3_PENALTY,
  );
  assert.equal(mixedRisk.score, -24.5);
  assert.equal(mixedRisk.verdict, "DEFENSIVE");
  assert.deepEqual(verifyBriefGrounding(mixedRiskPayload, mixedRisk), []);

  // The risk penalty is capped at 100: many flags cannot push stability below 0.
  const capped = groundedBriefVerdict({
    source: "test",
    data: {
      asOf: "2026-12-17T00:00:00.000Z",
      coins: [{ symbol: "AAA", change30d: 0, change7d: 0 }],
      flags: ["a", "b", "c", "d", "e", "f"],
      events: [],
    },
  });
  assert.equal(capped.components.riskPenalty, BRIEF_RISK_PENALTY_CAP);
  assert.equal(capped.components.stability, 0);
  assert.equal(capped.score, -35);

  // No numeric coin momentum: always NEUTRAL, even when the page has no risk items.
  const noMomentum = groundedBriefVerdict({
    source: "test",
    data: { asOf: "2026-12-17T00:00:00.000Z", coins: [{ symbol: "AAA", price: 1 }], events: [], flags: [] },
  });
  assert.equal(noMomentum.components.momentum, 0);
  assert.equal(noMomentum.score, 0);
  assert.equal(noMomentum.verdict, "NEUTRAL");
  assert.ok(noMomentum.dataGaps.some((gap) => /no numeric change7d or change30d/.test(gap)), noMomentum.dataGaps.join("; "));
  assert.ok(noMomentum.dataGaps.some((gap) => /no coin momentum/.test(gap)), noMomentum.dataGaps.join("; "));
});

test("resolveBriefField distinguishes a missing path from a present null", () => {
  assert.deepEqual(resolveBriefField(FIXTURE_BRIEF, "data.coins[2].change30d"), { found: true, value: 6.9 });
  assert.equal(resolveBriefField(FIXTURE_BRIEF, "data.flags[0]").found, true);
  assert.equal(resolveBriefField(FIXTURE_BRIEF, "data.coins[9]").found, false);
  assert.equal(resolveBriefField(FIXTURE_BRIEF, "data.missing").found, false);
  assert.equal(resolveBriefField(FIXTURE_BRIEF, "data.coins[0].missing").found, false);
  assert.deepEqual(resolveBriefField({ data: { x: null } }, "data.x"), { found: true, value: null });
});

test("CLI demo: fixture run exits 0, prints the grounded conclusion, citations, tamper control and no key is needed", () => {
  const run = runDemo();
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.equal(run.stderr, "");
  assert.match(run.stdout, /OFFLINE EXAMPLE FIXTURES/);
  assert.match(run.stdout, /not live market data/i);
  assert.match(run.stdout, /verdict\s+DEFENSIVE\s+\(computed score -38\.44, confidence 1\)/);
  assert.match(run.stdout, /components\s+momentum -5\.29\s+riskPenalty 100\s+stability 0/);
  assert.match(run.stdout, /BTC moved 2\.12% over 30d/);
  assert.match(run.stdout, /\[20\] brief\.data\.flags\[0\]/);
  assert.match(run.stdout, /tamper control\s+OK - fabricated change30d=999\.99 rejected/);
  assert.match(run.stdout, /grounding\s+OK - 8 evidence item\(s\) and 4 risk item\(s\) resolved in the paid \/brief payload/);
  assert.ok(!run.stdout.includes("BIQ_PRIVATE_KEY"), "the demo must not read or print a wallet key");
});

test("CLI demo --input reads the real captured paid /brief record offline and exits 0", () => {
  // Include a bare `--` separator as pnpm forwards it when invoked as
  // `pnpm verdict -- --input evidence/paid-call-output.txt`.
  const run = runDemo(["--", "--input", "evidence/paid-call-output.txt"]);
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.equal(run.stderr, "");
  assert.match(run.stdout, /OFFLINE CAPTURED INPUT/);
  assert.match(run.stdout, new RegExp(REAL_PAID_TX));
  assert.match(run.stdout, /recorded status\s+HTTP 200, network eip155:8453/);
  assert.match(run.stdout, /verdict\s+DEFENSIVE\s+\(computed score -94\.91, confidence 1\)/);
  assert.match(run.stdout, /grounding\s+OK - 8 evidence item\(s\) and 5 risk item\(s\) resolved in the paid \/brief payload/);
});

test("CLI demo exits non-zero on unusable input and bad arguments; --help exits 0", () => {
  const dir = mkdtempSync(join(tmpdir(), "biq-verdict-"));
  try {
    const notJson = join(dir, "not-json.txt");
    writeFileSync(notJson, "this file has no JSON object", "utf8");
    const badJson = runDemo(["--input", notJson]);
    assert.equal(badJson.status, 1);
    assert.match(badJson.stderr, /no JSON object found/);
    assert.equal(badJson.stdout, "");

    const noData = join(dir, "no-data.json");
    writeFileSync(noData, JSON.stringify({ hello: "world" }), "utf8");
    const badBrief = runDemo(["--input", noData]);
    assert.equal(badBrief.status, 1);
    assert.match(badBrief.stderr, /brief payload must be an object with a `data` object/);
    assert.equal(badBrief.stdout, "");

    const help = runDemo(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage: pnpm verdict/);
    assert.match(help.stdout, /No network request/);

    const unknown = runDemo(["--bogus"]);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown argument: --bogus/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
