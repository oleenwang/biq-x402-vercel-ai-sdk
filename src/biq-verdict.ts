/**
 * Grounded "agent verdict" over a purchased Blockchain IQ market brief.
 *
 * `biqMarketBrief` ($0.01, GET /brief) returns coins with 24h/7d/30d moves,
 * scheduled events and risk flags. `computeBriefVerdict()` turns that one paid
 * payload into a single deterministic conclusion — DEFENSIVE, NEUTRAL or
 * RISK-ON — and `verifyBriefGrounding()` proves that conclusion against the
 * payload it was bought from: every evidence item names the exact field it was
 * read from, every quote must appear verbatim in the brief, and every number in
 * a sentence must be the value at that named field. A failed check throws
 * (or is returned as a non-empty list) so a fabricated claim cannot be printed
 * as a verdict.
 *
 * The design follows the `biq-asset-verdict` skill from the companion
 * biq-x402-skills repository (a deterministically scored verdict whose claims
 * are resolved in the paid payloads), adapted to the single resource this
 * Vercel AI SDK package buys: the market brief. The score is a ranking/label
 * aid over observed moves and scheduled risk, not investment advice.
 *
 * Nothing in this module touches the network, x402, a wallet or process.env.
 * It is pure, offline TypeScript with no dependencies, so tests and the
 * offline demo can run with no key and no USDC.
 */

/** The only paid resource this verdict may cite. */
export const BRIEF_VERDICT_SOURCE = "brief" as const;

export type BriefVerdictLabel = "RISK-ON" | "NEUTRAL" | "DEFENSIVE";

/** Blend weights: momentum 65%, evidenced risk penalty 35%. */
export const BRIEF_MOMENTUM_WEIGHT = 0.65;
export const BRIEF_RISK_WEIGHT = 0.35;
/** Score thresholds. A brief with no numeric coin momentum is always NEUTRAL. */
export const BRIEF_RISK_ON_THRESHOLD = 15;
export const BRIEF_DEFENSIVE_THRESHOLD = -15;
/** Penalty weights per observed risk item, capped at 100. */
export const BRIEF_FLAG_PENALTY = 20;
export const BRIEF_IMPORTANCE_3_PENALTY = 35;
export const BRIEF_IMPORTANCE_2_PENALTY = 15;
export const BRIEF_RISK_PENALTY_CAP = 100;

export interface BriefEvidenceItem {
  kind: "number" | "quote";
  source: typeof BRIEF_VERDICT_SOURCE;
  /** Dotted/bracket path into the purchased brief body, e.g. `data.coins[0].change30d`. */
  field: string;
  /** Claimed value at `field`; numbers are compared with a 1e-6 relative tolerance. */
  value: unknown;
  /** For `number` items: the grounded sentence shown to a human. */
  say?: string;
  /** For `quote` items: text that must appear verbatim in the purchased brief. */
  text?: string;
  /** For risk items: penalty weight used in the risk component. */
  weight?: number;
  /** For event risk items: the importance value read from `importanceField`. */
  importance?: number;
  importanceField?: string;
}

export interface BriefCoinReading {
  index: number;
  symbol: string;
  change24h: number | null;
  change7d: number | null;
  change30d: number | null;
  /** Computed coin momentum on [-100, 100], or null when neither 7d nor 30d is numeric. */
  momentum: number | null;
}

export interface BriefVerdict {
  asset: "brief";
  verdict: BriefVerdictLabel;
  /** Computed blend: 0.65 * momentum - 0.35 * riskPenalty (range [-100, 65]). */
  score: number;
  /** Coverage of the inputs, not a probability of being right. */
  confidence: number;
  components: {
    /** Average coin momentum on [-100, 100] from 30d (65%) and 7d (35%) moves. */
    momentum: number;
    /** Penalty from flags and high-importance events, capped at 100. */
    riskPenalty: number;
    /** 100 - riskPenalty (0 = maximally penalised, 100 = no evidenced risk). */
    stability: number;
  };
  weights: { momentum: typeof BRIEF_MOMENTUM_WEIGHT; risk: typeof BRIEF_RISK_WEIGHT };
  thresholds: { riskOn: typeof BRIEF_RISK_ON_THRESHOLD; defensive: typeof BRIEF_DEFENSIVE_THRESHOLD };
  asOf: string | null;
  coins: BriefCoinReading[];
  evidence: BriefEvidenceItem[];
  risks: BriefEvidenceItem[];
  dataGaps: string[];
  /**
   * Human-facing conclusion built only from the verified evidence sentences and
   * risk quotes above. `verifyBriefGrounding()` checks that it equals the
   * render of those items, so it cannot contain a number or quote that was not
   * checked against the paid brief.
   */
  text: string;
}

/** Thrown when the brief payload itself is unusable (not an object with `data`). */
export class BiqVerdictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BiqVerdictError";
  }
}

/** Thrown by `assertBriefGrounding()` / `groundedBriefVerdict()` when a claim is not grounded. */
export class BiqVerdictGroundingError extends BiqVerdictError {
  readonly problems: string[];

  constructor(problems: readonly string[]) {
    super(`brief verdict grounding FAILED: ${problems.length} problem(s): ${problems.join("; ")}`);
    this.name = "BiqVerdictGroundingError";
    this.problems = [...problems];
  }
}

type JsonRecord = Record<string, unknown>;

const NUMBER_PATTERN = /(?<![\w.])(-?\d+(?:\.\d+)?)(?![\w.])/g;
const PATH_PATTERN = /[^.\[\]]+|\[\d+\]/g;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, low = -1, high = 1): number {
  return Math.max(low, Math.min(high, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const text = String(value);
  if (!/[eE]/.test(text)) return text;
  return value.toFixed(12).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function describe(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean" || value === null || value === undefined) return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function sameNumber(left: number, right: number): boolean {
  if (left === right) return true;
  const scale = Math.max(Math.abs(left), Math.abs(right), 1);
  return Math.abs(left - right) <= scale * 1e-6;
}

function valuesMatch(actual: unknown, expected: unknown): boolean {
  if (typeof actual === "number" && typeof expected === "number" && Number.isFinite(actual) && Number.isFinite(expected)) {
    return sameNumber(actual, expected);
  }
  return actual === expected;
}

/**
 * Resolve a dotted/bracket path (`data.coins[2].change30d`) in a payload.
 * `found` distinguishes a missing path from a present `null`.
 */
export function resolveBriefField(payload: unknown, field: string): { found: boolean; value: unknown } {
  let current: unknown = payload;
  for (const part of field.match(PATH_PATTERN) ?? []) {
    if (part.startsWith("[")) {
      const index = Number(part.slice(1, -1));
      if (!Array.isArray(current) || !Number.isInteger(index) || index < 0 || index >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[index];
    } else {
      if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, part)) {
        return { found: false, value: undefined };
      }
      current = current[part];
    }
  }
  return { found: true, value: current };
}

function collectNumericLeaves(value: unknown, out: number[] = []): number[] {
  if (Array.isArray(value)) {
    for (const item of value) collectNumericLeaves(item, out);
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) collectNumericLeaves(item, out);
  } else {
    const number = asNumber(value);
    if (number !== null) out.push(number);
  }
  return out;
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) collectStrings(item, out);
  } else if (typeof value === "string") {
    out.push(value);
  }
  return out;
}

function quoteAppearsVerbatim(strings: readonly string[], quote: string): boolean {
  return strings.some((text) => text.includes(quote));
}

/**
 * Render the human-facing grounded conclusion from the verdict label and its
 * evidence/risk items. Every number emitted here is either (a) the value of a
 * cited `number` field or (b) inside a verbatim `quote` (with event importance
 * read from `importanceField`), so `verifyBriefGrounding()` can validate the
 * rendering by validating the items it is built from.
 */
export function renderBriefConclusion(verdict: Pick<BriefVerdict, "verdict" | "evidence" | "risks">): string {
  const lines: string[] = [`Brief verdict: ${verdict.verdict}.`];
  if (verdict.evidence.length > 0) {
    lines.push("", "Momentum read (each number cited from the paid brief):");
    for (const item of verdict.evidence) lines.push(`- ${item.say ?? ""}`);
  } else {
    lines.push("", "Momentum read: no numeric coin momentum fields were present in the brief.");
  }
  if (verdict.risks.length > 0) {
    lines.push("", "Risk read (each quote verbatim from the paid brief):");
    for (const item of verdict.risks) {
      const suffix = item.importance !== undefined ? ` (importance ${formatNumber(item.importance)})` : "";
      lines.push(`- "${item.text ?? ""}"${suffix}`);
    }
  } else {
    lines.push("", "Risk read: no risk flags or high-importance events were reported in the brief.");
  }
  return lines.join("\n");
}

/**
 * Turn a purchased `/brief` payload into a grounded verdict.
 *
 * The payload is the brief body as returned by `biqMarketBrief` in
 * `result.data`: `{ source, disclaimer, terms, data: { asOf, coins, events, flags } }`.
 * Missing arrays/fields become recorded `dataGaps`, never invented values.
 */
export function computeBriefVerdict(payload: unknown): BriefVerdict {
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new BiqVerdictError("brief payload must be an object with a `data` object (the body returned by GET /brief)");
  }
  const data = payload.data;
  const gaps: string[] = [];
  const evidence: BriefEvidenceItem[] = [];
  const risks: BriefEvidenceItem[] = [];
  const coins: BriefCoinReading[] = [];

  const asOf = typeof data.asOf === "string" ? data.asOf : null;
  if (asOf === null) gaps.push("brief has no `data.asOf` timestamp");

  // ---- momentum: 30d (65%) and 7d (35%) moves of each coin in the brief ----
  let momentumSum = 0;
  let momentumCount = 0;
  const rawCoins = data.coins;
  if (Array.isArray(rawCoins)) {
    for (let index = 0; index < rawCoins.length; index += 1) {
      const row = rawCoins[index];
      if (!isRecord(row)) {
        gaps.push(`data.coins[${index}] is not an object`);
        continue;
      }
      const symbol =
        typeof row.symbol === "string" && row.symbol.trim().length > 0 ? row.symbol.trim().toUpperCase() : `coin[${index}]`;
      const change24h = asNumber(row.change24h);
      const change7d = asNumber(row.change7d);
      const change30d = asNumber(row.change30d);
      const parts: Array<[number, number]> = [];
      if (change30d !== null) {
        parts.push([0.65, clamp(change30d / 30)]);
        evidence.push({
          kind: "number",
          source: BRIEF_VERDICT_SOURCE,
          field: `data.coins[${index}].change30d`,
          value: change30d,
          say: `${symbol} moved ${formatNumber(change30d)}% over 30d`,
        });
      }
      if (change7d !== null) {
        parts.push([0.35, clamp(change7d / 14)]);
        evidence.push({
          kind: "number",
          source: BRIEF_VERDICT_SOURCE,
          field: `data.coins[${index}].change7d`,
          value: change7d,
          say: `${symbol} moved ${formatNumber(change7d)}% over 7d`,
        });
      }
      let coinMomentum: number | null = null;
      if (parts.length > 0) {
        const weight = parts.reduce((sum, [w]) => sum + w, 0);
        coinMomentum = (100 * parts.reduce((sum, [w, v]) => sum + w * v, 0)) / weight;
        momentumSum += coinMomentum;
        momentumCount += 1;
      } else {
        gaps.push(`data.coins[${index}] (${symbol}) has no numeric change7d or change30d`);
      }
      coins.push({ index, symbol, change24h, change7d, change30d, momentum: coinMomentum });
    }
    if (rawCoins.length === 0) gaps.push("brief has no coin rows under `data.coins`");
  } else {
    gaps.push("brief has no `data.coins` array");
  }
  if (momentumCount === 0) gaps.push("no coin momentum in the brief");

  // ---- risk: flags and importance-2/3 events become verbatim quote items ----
  let penaltyRaw = 0;
  const rawFlags = data.flags;
  if (Array.isArray(rawFlags)) {
    for (let index = 0; index < rawFlags.length; index += 1) {
      const flag = rawFlags[index];
      if (typeof flag !== "string" || flag.length === 0) {
        gaps.push(`data.flags[${index}] is not a non-empty string`);
        continue;
      }
      penaltyRaw += BRIEF_FLAG_PENALTY;
      risks.push({
        kind: "quote",
        source: BRIEF_VERDICT_SOURCE,
        field: `data.flags[${index}]`,
        value: flag,
        text: flag,
        weight: BRIEF_FLAG_PENALTY,
      });
    }
  } else {
    gaps.push("brief has no `data.flags` array");
  }

  const rawEvents = data.events;
  if (Array.isArray(rawEvents)) {
    for (let index = 0; index < rawEvents.length; index += 1) {
      const event = rawEvents[index];
      if (!isRecord(event)) {
        gaps.push(`data.events[${index}] is not an object`);
        continue;
      }
      const importance = asNumber(event.importance);
      if (importance === null || importance < 2) continue;
      const weight = importance >= 3 ? BRIEF_IMPORTANCE_3_PENALTY : BRIEF_IMPORTANCE_2_PENALTY;
      const title = typeof event.title === "string" ? event.title : "";
      if (title.length === 0) {
        gaps.push(`data.events[${index}] has no title to quote`);
        continue;
      }
      penaltyRaw += weight;
      risks.push({
        kind: "quote",
        source: BRIEF_VERDICT_SOURCE,
        field: `data.events[${index}].title`,
        value: title,
        text: title,
        weight,
        importance,
        importanceField: `data.events[${index}].importance`,
      });
    }
  } else {
    gaps.push("brief has no `data.events` array");
  }

  const momentum = momentumCount > 0 ? momentumSum / momentumCount : 0;
  const riskPenalty = Math.min(BRIEF_RISK_PENALTY_CAP, penaltyRaw);
  const stability = BRIEF_RISK_PENALTY_CAP - riskPenalty;
  const score = round2(BRIEF_MOMENTUM_WEIGHT * momentum - BRIEF_RISK_WEIGHT * riskPenalty);
  let verdict: BriefVerdictLabel;
  if (momentumCount === 0) verdict = "NEUTRAL";
  else if (score >= BRIEF_RISK_ON_THRESHOLD) verdict = "RISK-ON";
  else if (score <= BRIEF_DEFENSIVE_THRESHOLD) verdict = "DEFENSIVE";
  else verdict = "NEUTRAL";

  let confidence = 0.4;
  if (momentumCount > 0) confidence += 0.15;
  if (Array.isArray(rawEvents)) confidence += 0.15;
  if (Array.isArray(rawFlags)) confidence += 0.15;
  if (gaps.length === 0) confidence += 0.15;
  confidence = round2(Math.max(0, Math.min(1, confidence)));

  const result: BriefVerdict = {
    asset: "brief",
    verdict,
    score,
    confidence,
    components: {
      momentum: round2(momentum),
      riskPenalty: round2(riskPenalty),
      stability: round2(stability),
    },
    weights: { momentum: BRIEF_MOMENTUM_WEIGHT, risk: BRIEF_RISK_WEIGHT },
    thresholds: { riskOn: BRIEF_RISK_ON_THRESHOLD, defensive: BRIEF_DEFENSIVE_THRESHOLD },
    asOf,
    coins,
    evidence,
    risks,
    dataGaps: gaps,
    text: "",
  };
  result.text = renderBriefConclusion(result);
  return result;
}

function checkEvidenceItem(
  item: unknown,
  payload: unknown,
  leaves: readonly number[],
  strings: readonly string[],
  label: string,
): string[] {
  if (!isRecord(item)) return [`${label}: item is not an object`];
  const source = typeof item.source === "string" ? item.source : "";
  const field = typeof item.field === "string" ? item.field : "";
  if (source !== BRIEF_VERDICT_SOURCE) {
    return [`${label} ${source || "(missing source)"}.${field || "(missing field)"}: only the paid "brief" payload may be cited`];
  }
  if (!field) return [`${label}: item has no payload field`];

  const problems: string[] = [];
  const resolved = resolveBriefField(payload, field);
  if (!resolved.found) {
    problems.push(`${label} brief.${field}: path not found in the paid payload`);
  } else if (!valuesMatch(resolved.value, item.value)) {
    problems.push(`${label} brief.${field}: claims ${describe(item.value)} but the paid payload has ${describe(resolved.value)}`);
  }

  if (item.kind === "quote") {
    const text = typeof item.text === "string" ? item.text : "";
    if (text.length === 0) problems.push(`${label} brief.${field}: quote is empty`);
    else if (!quoteAppearsVerbatim(strings, text)) {
      problems.push(`${label} brief.${field}: quoted text ${describe(text)} is not verbatim in the paid payload`);
    }
    if (item.importanceField !== undefined || item.importance !== undefined) {
      if (typeof item.importanceField !== "string" || item.importanceField.length === 0) {
        problems.push(`${label} brief.${field}: importance carries no payload field to verify`);
      } else {
        const importanceResolved = resolveBriefField(payload, item.importanceField);
        if (!importanceResolved.found) {
          problems.push(`${label} brief.${item.importanceField}: importance path not found in the paid payload`);
        } else if (!valuesMatch(importanceResolved.value, item.importance)) {
          problems.push(
            `${label} brief.${item.importanceField}: claims importance ${describe(item.importance)} but the paid payload has ${describe(importanceResolved.value)}`,
          );
        }
      }
    }
    return problems;
  }

  if (item.kind === "number") {
    const say = typeof item.say === "string" ? item.say : "";
    if (say.length === 0) problems.push(`${label} brief.${field}: evidence sentence is empty`);
    const cited = asNumber(item.value);
    if (cited === null) {
      problems.push(`${label} brief.${field}: numeric evidence must carry a finite numeric value`);
      return problems;
    }
    for (const token of say.match(NUMBER_PATTERN) ?? []) {
      const number = Number(token);
      if (!Number.isFinite(number)) continue;
      if (sameNumber(number, cited)) continue;
      if (leaves.some((leaf) => sameNumber(number, leaf))) {
        // Strict rule: a sentence may only quote the value of its own cited
        // field, never some other number that merely happens to exist in the
        // payload somewhere else.
        problems.push(
          `${label} brief.${field}: the number ${token} in ${describe(say)} is not the cited value ${describe(item.value)}`,
        );
        continue;
      }
      problems.push(`${label} brief.${field}: the number ${token} in ${describe(say)} is not in the paid data`);
    }
    return problems;
  }

  problems.push(`${label} brief.${field}: unknown evidence kind ${describe(item.kind)}`);
  return problems;
}

/**
 * Check every claim in `verdict` against the exact brief payload it was built
 * from. Returns a list of human-readable problems; an empty list means fully
 * grounded.
 *
 * Rules:
 *  - each `evidence` / `risks` item's `field` must resolve in the payload and
 *    equal `value` (numbers with a 1e-6 relative tolerance);
 *  - a `quote` item's `text` must appear verbatim in a string of the payload,
 *    and its optional `importance` must equal the value at `importanceField`;
 *  - a `number` item's `say` may contain only the cited value (plus digits
 *    glued to letters, like `30d`, which are not numbers for this check);
 *  - `verdict.text` must equal `renderBriefConclusion(verdict)`, and `asOf`
 *    must equal the payload's `data.asOf`.
 */
export function verifyBriefGrounding(payload: unknown, verdict: BriefVerdict): string[] {
  if (!isRecord(payload)) return ["the purchased brief payload is missing or not an object"];
  if (!isRecord(verdict) || !Array.isArray(verdict.evidence) || !Array.isArray(verdict.risks)) {
    return ["the verdict must carry evidence[] and risks[] arrays"];
  }
  const problems: string[] = [];
  const leaves = collectNumericLeaves(payload);
  const strings = collectStrings(payload);

  if (verdict.verdict !== "RISK-ON" && verdict.verdict !== "NEUTRAL" && verdict.verdict !== "DEFENSIVE") {
    problems.push(`verdict label ${describe(verdict.verdict)} is not one of RISK-ON, NEUTRAL, DEFENSIVE`);
  }

  const payloadData = isRecord(payload.data) ? payload.data : null;
  const payloadAsOf = payloadData && typeof payloadData.asOf === "string" ? payloadData.asOf : null;
  if (verdict.asOf !== payloadAsOf) {
    problems.push(`verdict asOf ${describe(verdict.asOf)} does not match the paid payload (${describe(payloadAsOf)})`);
  }

  const groups: Array<[string, unknown[]]> = [
    ["evidence", verdict.evidence],
    ["risk", verdict.risks],
  ];
  for (const [label, items] of groups) {
    for (let index = 0; index < items.length; index += 1) {
      problems.push(...checkEvidenceItem(items[index], payload, leaves, strings, `${label}[${index}]`));
    }
  }

  let expectedText: string;
  try {
    expectedText = renderBriefConclusion(verdict);
  } catch {
    expectedText = "";
  }
  if (typeof verdict.text !== "string") {
    problems.push("verdict text is missing");
  } else if (verdict.text !== expectedText) {
    problems.push("verdict text does not equal the verified conclusion rendered from its evidence/risks");
  }
  return problems;
}

/**
 * Throw `BiqVerdictGroundingError` if any claim is not grounded in `payload`.
 * Call this before printing or returning a verdict as trustworthy.
 */
export function assertBriefGrounding(payload: unknown, verdict: BriefVerdict): void {
  const problems = verifyBriefGrounding(payload, verdict);
  if (problems.length > 0) throw new BiqVerdictGroundingError(problems);
}

/**
 * Compute the verdict and verify it in one step. Throws
 * `BiqVerdictGroundingError` if the grounding check fails, so a caller cannot
 * accidentally present an unverified conclusion.
 */
export function groundedBriefVerdict(payload: unknown): BriefVerdict {
  const verdict = computeBriefVerdict(payload);
  assertBriefGrounding(payload, verdict);
  return verdict;
}
