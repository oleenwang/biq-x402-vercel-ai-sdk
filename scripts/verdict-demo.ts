/**
 * Offline grounded-verdict demo over a Blockchain IQ `/brief` payload.
 *
 *   pnpm verdict
 *     Repository fixture `OFFLINE_FIXTURES["/brief"]` (labelled example data,
 *     localhost mock seller fixture). No network, no key, no USDC.
 *
 *   pnpm verdict -- --input evidence/paid-call-output.txt
 *     Re-read a recorded capture offline: the already-settled 2026-12-16
 *     `/brief` tool response in `evidence/paid-call-output.txt`. Still no
 *     network, no key and no new payment — the capture is just input data.
 *
 * Either way the script computes the verdict, runs the grounding check against
 * the exact payload it read, and exits non-zero if grounding fails or the
 * input is unusable. It never reads BIQ_PRIVATE_KEY.
 */
import { readFileSync } from "node:fs";
import { OFFLINE_FIXTURES } from "../src/biq-fixtures.ts";
import {
  BiqVerdictError,
  BiqVerdictGroundingError,
  computeBriefVerdict,
  groundedBriefVerdict,
  renderBriefConclusion,
  verifyBriefGrounding,
  type BriefVerdict,
} from "../src/biq-verdict.ts";

const USAGE = [
  "Usage: pnpm verdict [-- --input <path>] [--help]",
  "  (default)          offline repository fixture OFFLINE_FIXTURES[\"/brief\"] (example data, no payment)",
  "  --input <path>     read a recorded /brief body or a captured tool response JSON/text file instead",
  "  --help             show this help",
  "No network request is made and no wallet key is read in any mode.",
].join("\n");

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface ParsedArgs {
  help: boolean;
  input: string | null;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  let help = false;
  let input: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") {
      // pnpm may forward the `--` separator itself; accept and ignore it.
      continue;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--input") {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) throw new BiqVerdictError("--input needs a file path");
      input = next;
      index += 1;
    } else {
      throw new BiqVerdictError(`unknown argument: ${arg}`);
    }
  }
  return { help, input };
}

interface LoadedInput {
  brief: unknown;
  capturedTx: string | null;
  recordedStatus: number | null;
  recordedNetwork: string | null;
  isToolRecord: boolean;
  path: string;
}

/** Accept a raw `/brief` body or a full captured tool response (e.g. evidence/paid-call-output.txt). */
function loadInput(path: string): LoadedInput {
  const text = readFileSync(path, "utf8");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new BiqVerdictError(`${path}: no JSON object found`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch (error) {
    throw new BiqVerdictError(`${path}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  if (!isRecord(parsed)) throw new BiqVerdictError(`${path}: input is not a JSON object`);
  const isToolRecord = typeof parsed.path === "string" && typeof parsed.status === "number" && isRecord(parsed.data);
  const brief = isToolRecord ? parsed.data : parsed;
  return {
    brief,
    capturedTx: typeof parsed.transaction === "string" ? parsed.transaction : null,
    recordedStatus: typeof parsed.status === "number" ? parsed.status : null,
    recordedNetwork: typeof parsed.network === "string" ? parsed.network : null,
    isToolRecord,
    path,
  };
}

/** Mutate a copy of the verdict and prove the grounding check refuses it. */
function runTamperControl(brief: unknown, verdict: BriefVerdict): string {
  const tampered: BriefVerdict = structuredClone(verdict);
  const target = tampered.evidence.find((item) => item.field === "data.coins[0].change30d") ?? tampered.evidence[0];
  if (!target) return "SKIPPED - the verdict has no numeric evidence item to tamper with";
  target.value = 999.99;
  tampered.text = renderBriefConclusion(tampered);
  const problems = verifyBriefGrounding(brief, tampered);
  if (problems.length === 0) throw new BiqVerdictError("tamper control was not rejected by verifyBriefGrounding");
  return `OK - fabricated change30d=999.99 rejected (${problems.length} grounding problem(s))`;
}

function formatValue(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

function renderReport(
  verdict: BriefVerdict,
  context: { mode: string; source: string; recordedTx: string | null; recordedStatus: number | null; recordedNetwork: string | null },
): string {
  const lines: string[] = [];
  lines.push("Blockchain IQ grounded brief verdict — offline demo (no network, no key, no USDC)");
  lines.push(`mode             ${context.mode}`);
  lines.push(`source           ${context.source}`);
  if (context.recordedTx) {
    lines.push(`recorded tx      ${context.recordedTx} (from the recorded capture; not re-fetched or verified on-chain by this demo)`);
    if (context.recordedStatus !== null) {
      lines.push(`recorded status  HTTP ${context.recordedStatus}${context.recordedNetwork ? `, network ${context.recordedNetwork}` : ""}`);
    }
  }
  lines.push("");
  lines.push(`verdict          ${verdict.verdict}  (computed score ${verdict.score}, confidence ${verdict.confidence})`);
  lines.push(
    `components       momentum ${verdict.components.momentum}  riskPenalty ${verdict.components.riskPenalty}  stability ${verdict.components.stability}`,
  );
  lines.push(
    `weights          momentum ${verdict.weights.momentum}  risk penalty ${verdict.weights.risk}  (risk-on >= ${verdict.thresholds.riskOn}, defensive <= ${verdict.thresholds.defensive})`,
  );
  lines.push(`asOf             ${verdict.asOf ?? "unknown"}`);
  lines.push("");
  lines.push("grounded conclusion (built only from the verified evidence and quotes below):");
  for (const line of verdict.text.split("\n")) lines.push(`  ${line}`);
  lines.push("");
  lines.push(`evidence (${verdict.evidence.length} item(s), each path resolved in the paid /brief payload):`);
  for (const item of verdict.evidence) {
    lines.push(`  - brief.${item.field} = ${formatValue(item.value)}`);
    lines.push(`      ${item.say ?? ""}`);
  }
  if (verdict.evidence.length === 0) lines.push("  (none)");
  lines.push("");
  lines.push(`risks (${verdict.risks.length} item(s), each quote verbatim in the paid /brief payload):`);
  for (const item of verdict.risks) {
    const importance = item.importance !== undefined ? ` (importance ${item.importance} from brief.${item.importanceField})` : "";
    lines.push(`  - [${item.weight ?? 0}] brief.${item.field}: ${JSON.stringify(item.text ?? "")}${importance}`);
  }
  if (verdict.risks.length === 0) lines.push("  (none)");
  lines.push("");
  if (verdict.dataGaps.length > 0) {
    lines.push("data gaps:");
    for (const gap of verdict.dataGaps) lines.push(`  - ${gap}`);
    lines.push("");
  }
  return lines.join("\n");
}

async function run(): Promise<number> {
  let args: ParsedArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }

  let brief: unknown;
  let context: { mode: string; source: string; recordedTx: string | null; recordedStatus: number | null; recordedNetwork: string | null };
  if (args.input) {
    let loaded: LoadedInput;
    try {
      loaded = loadInput(args.input);
    } catch (error) {
      console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
    brief = loaded.brief;
    context = {
      mode: "OFFLINE CAPTURED INPUT — recorded payload re-read offline; no new network request or payment",
      source: `${loaded.path}${loaded.isToolRecord ? " (recorded tool response; brief body at .data)" : " (brief body)"}`,
      recordedTx: loaded.capturedTx,
      recordedStatus: loaded.recordedStatus,
      recordedNetwork: loaded.recordedNetwork,
    };
  } else {
    brief = OFFLINE_FIXTURES["/brief"];
    context = {
      mode: "OFFLINE EXAMPLE FIXTURES — repository fixture, example data only, NOT live market data",
      source: 'OFFLINE_FIXTURES["/brief"] in src/biq-fixtures.ts (fixture: true, synthetic mock-seller data)',
      recordedTx: null,
      recordedStatus: null,
      recordedNetwork: null,
    };
  }

  let verdict: BriefVerdict;
  try {
    verdict = groundedBriefVerdict(brief);
  } catch (error) {
    if (error instanceof BiqVerdictGroundingError) {
      console.log(renderReport(computeBriefVerdict(brief), context).trimEnd());
      console.log("");
      console.log(`grounding        FAILED - ${error.problems.length} problem(s):`);
      for (const problem of error.problems) console.log(`  - ${problem}`);
      return 1;
    }
    if (error instanceof BiqVerdictError) {
      console.error(`error: ${error.message}`);
      return 1;
    }
    throw error;
  }

  console.log(renderReport(verdict, context));
  let tamper: string;
  try {
    tamper = runTamperControl(brief, verdict);
  } catch (error) {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  console.log(`tamper control   ${tamper}`);
  console.log(
    `grounding        OK - ${verdict.evidence.length} evidence item(s) and ${verdict.risks.length} risk item(s) resolved in the paid /brief payload; conclusion grounded`,
  );
  if (verdict.dataGaps.length > 0) {
    console.log(`                 with ${verdict.dataGaps.length} recorded data gap(s); see above`);
  }
  return 0;
}

process.exitCode = await run();
