/**
 * Blockchain IQ Signed Oracle — local verification of the hybrid
 * (ECDSA + ML-DSA-65 + SLH-DSA-SHA2-128f) attestation returned by
 * `GET /api/x402/v1/oracle/price/{symbol}` ($0.03 USDC on Base).
 *
 * Why this exists: the other three tools buy *data*. This one buys a
 * *signed claim* and proves, offline, that Blockchain IQ's oracle key
 * really signed it — before the agent is allowed to use the number.
 *
 * What is verified (all local, no key, no RPC):
 *   1. binding   — `digest` === `pq.digest`, a 32-byte hex string.
 *   2. ECDSA     — recover the signer from `signature` over the EIP-712
 *                  `digest` and compare it with `keys.ecdsa.signer`
 *                  (and with the report's own `signer` field).
 *   3. ML-DSA-65 — FIPS 204 verify over the same digest, context
 *                  `keys.postQuantum.reportContext` ("BIQ Oracle report v1").
 *   4. SLH-DSA   — FIPS 205 SHA2-128f verify over the same digest and
 *                  context (same context string for both PQ algorithms).
 *   5. freshness — `report.observedAt <= now < report.expiresAt`
 *                  (both unix seconds, carried as decimal strings).
 *   6. price     — `report.value / 10**decimals === priceUsd` and the
 *                  symbol / feed / chain / verifier are the pinned ones.
 *
 * Daily transparency log (`GET /oracle/log/{YYYY-MM-DD}`, free):
 *   root = SHA-256 over that UTC day's report digests, sorted and
 *   concatenated (32 bytes each); the root is signed with the same PQ
 *   keys under `keys.postQuantum.logContext` ("BIQ Oracle daily log v1").
 *
 * The published keys come from the free `GET /oracle/keys` endpoint and
 * are cached by the caller; pin them once and re-verify against the pin.
 */
import { createHash } from "node:crypto";
import { tool } from "ai";
import { z } from "zod";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { recoverAddress } from "viem";
import { BIQ_BASE_URL, biqPaidGet, type BiqPaidFetchOptions, type BiqPaidResponse } from "./biq-x402.ts";

/** Tokenized-equity symbols the signed oracle serves. Others return HTTP 404 and are NOT charged. */
export const BIQ_ORACLE_SYMBOLS = ["WETH", "cbXRP", "cbBTC", "cbETH"] as const;
export type BiqOracleSymbol = (typeof BIQ_ORACLE_SYMBOLS)[number];
/** List price of GET /oracle/price/{symbol}: $0.03 USDC on Base (30000 atomic). */
export const BIQ_ORACLE_PRICE_USD = "$0.03";
export const BIQ_ORACLE_PRICE_ATOMIC = "30000";

export interface BiqOracleKeyEntry {
  alg: string;
  keyId: string;
  /** base64 public key: 1952 bytes for ML-DSA-65, 32 bytes for SLH-DSA-SHA2-128f. */
  publicKey: string;
}

/** `data` of the free GET /oracle/keys response. */
export interface BiqOracleKeys {
  scheme: string;
  network: string;
  chainId: number;
  verifier: string;
  ecdsa: { alg: string; signer: string };
  postQuantum: { scheme: string; keys: BiqOracleKeyEntry[]; reportContext: string; logContext: string };
  howToVerify?: string;
}

export interface BiqOracleReportEnvelope {
  source?: string;
  disclaimer?: string;
  terms?: string;
  data: BiqOracleReportData;
}

/** `data` of the paid GET /oracle/price/{symbol} response. */
export interface BiqOracleReportData {
  feed: string;
  symbol: string;
  priceUsd: number;
  network: string;
  chainId: number;
  verifier: string;
  signer: string;
  report: {
    feedId: string;
    value: string;
    decimals: number;
    observedAt: string;
    expiresAt: string;
    metaHash: string;
    [k: string]: unknown;
  };
  /** ECDSA secp256k1 signature over `digest` (65-byte hex). */
  signature: string;
  /** JSON string (usually) with block_number, grade, previous_price_usd, n_pools, flags. */
  meta: string | Record<string, unknown>;
  check: { decision: string; concerns: string[]; review: unknown };
  howToVerify?: string;
  /** EIP-712 digest of the report; the 32-byte message all four signatures cover. */
  digest: string;
  pq: {
    scheme: string;
    digest: string;
    context: string;
    signatures: Array<{ alg: string; keyId: string; signature: string }>;
  };
}

export interface BiqOracleAlgorithmResult {
  alg: string;
  keyId: string;
  /** false when keyId is not in the published key set. */
  knownKey: boolean;
  verified: boolean;
  error?: string;
}

export interface BiqOracleVerification {
  /** true only when every required check passed. */
  verified: boolean;
  scheme: string;
  digest: string | null;
  symbol: string | null;
  feed: string | null;
  priceUsd: number | null;
  observedAt: number | null;
  expiresAt: number | null;
  ageSeconds: number | null;
  grade: string | null;
  decision: string | null;
  checks: {
    digestBinding: boolean;
    contextMatches: boolean;
    ecdsaSignerRecovered: string | null;
    ecdsaSignerMatches: boolean;
    postQuantum: BiqOracleAlgorithmResult[];
    postQuantumAllVerified: boolean;
    valueMatchesPrice: boolean;
    freshness: "fresh" | "expired" | "not-yet-valid" | "unknown";
    networkPinned: boolean;
  };
  failures: string[];
}

export interface BiqOracleLogReport {
  digest: string;
  feed?: string;
  value?: string;
  decimals?: number;
  observedAt?: string;
  issuedAt?: string;
}

/** `data` of the free GET /oracle/log/{YYYY-MM-DD} response. */
export interface BiqOracleDailyLog {
  day: string;
  complete: boolean;
  count: number;
  reports: BiqOracleLogReport[];
  root: string;
  rootSignatures: {
    scheme: string;
    digest: string;
    context: string;
    signatures: Array<{ alg: string; keyId: string; signature: string }>;
  };
}

export interface BiqOracleLogVerification {
  verified: boolean;
  day: string | null;
  complete: boolean | null;
  count: number;
  rootComputed: string | null;
  rootPublished: string | null;
  rootMatches: boolean;
  digestBinding: boolean;
  contextMatches: boolean;
  postQuantum: BiqOracleAlgorithmResult[];
  postQuantumAllVerified: boolean;
  failures: string[];
}

/* -------------------------------------------------------------------------- */
/* helpers                                                                    */
/* -------------------------------------------------------------------------- */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Accept either a bare `data` object or a full `{ source, data }` envelope. */
function unwrapData(input: unknown): unknown {
  if (isRecord(input) && isRecord(input.data) && !("digest" in input)) return input.data;
  return input;
}

function base64ToBytes(b64: string): Uint8Array {
  const buf = Buffer.from(b64, "base64");
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  return Uint8Array.from(Buffer.from(clean, "hex"));
}

function bytesToHex(bytes: Uint8Array): `0x${string}` {
  return `0x${Buffer.from(bytes).toString("hex")}` as `0x${string}`;
}

function lower(v: string): string {
  return v.toLowerCase();
}

function toUnixSeconds(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v);
  return null;
}

function parseMeta(meta: unknown): Record<string, unknown> {
  if (isRecord(meta)) return meta;
  if (typeof meta === "string") {
    try {
      const parsed: unknown = JSON.parse(meta);
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * Normalise the free `/oracle/keys` body into `BiqOracleKeys`.
 * Accepts `{ data: ... }` (the live envelope) or the bare object.
 */
export function parseBiqOracleKeys(payload: unknown): BiqOracleKeys {
  const raw = unwrapData(payload);
  if (!isRecord(raw)) throw new Error("oracle keys: body is not an object");
  const ecdsa = isRecord(raw.ecdsa) ? raw.ecdsa : {};
  const postQuantum = isRecord(raw.postQuantum) ? raw.postQuantum : {};
  const keys = Array.isArray(postQuantum.keys) ? postQuantum.keys : [];
  const parsedKeys: BiqOracleKeyEntry[] = keys.map((k) => {
    const e = isRecord(k) ? k : {};
    return {
      alg: typeof e.alg === "string" ? e.alg : "",
      keyId: typeof e.keyId === "string" ? e.keyId : "",
      publicKey: typeof e.publicKey === "string" ? e.publicKey : "",
    };
  });
  return {
    scheme: typeof raw.scheme === "string" ? raw.scheme : "",
    network: typeof raw.network === "string" ? raw.network : "",
    chainId: typeof raw.chainId === "number" ? raw.chainId : 0,
    verifier: typeof raw.verifier === "string" ? raw.verifier : "",
    ecdsa: {
      alg: typeof ecdsa.alg === "string" ? ecdsa.alg : "",
      signer: typeof ecdsa.signer === "string" ? ecdsa.signer : "",
    },
    postQuantum: {
      scheme: typeof postQuantum.scheme === "string" ? postQuantum.scheme : "",
      keys: parsedKeys,
      reportContext: typeof postQuantum.reportContext === "string" ? postQuantum.reportContext : "",
      logContext: typeof postQuantum.logContext === "string" ? postQuantum.logContext : "",
    },
    howToVerify: typeof raw.howToVerify === "string" ? raw.howToVerify : undefined,
  };
}

/** Verify one PQ signature over a 32-byte digest with the FIPS context string. */
export function verifyBiqPostQuantumSignature(
  alg: string,
  signatureBase64: string,
  digest: Uint8Array,
  publicKeyBase64: string,
  context: string,
): boolean {
  const sig = base64ToBytes(signatureBase64);
  const pk = base64ToBytes(publicKeyBase64);
  const ctx = new TextEncoder().encode(context);
  if (alg === "ML-DSA-65") return ml_dsa65.verify(sig, digest, pk, { context: ctx });
  if (alg === "SLH-DSA-SHA2-128f") return slh_dsa_sha2_128f.verify(sig, digest, pk, { context: ctx });
  throw new Error(`unsupported post-quantum algorithm: ${alg}`);
}

function verifyPqList(
  signatures: Array<{ alg: string; keyId: string; signature: string }>,
  digest: Uint8Array,
  keys: BiqOracleKeys,
  context: string,
): { results: BiqOracleAlgorithmResult[]; allVerified: boolean } {
  const results: BiqOracleAlgorithmResult[] = signatures.map((s) => {
    const key = keys.postQuantum.keys.find((k) => k.keyId === s.keyId && k.alg === s.alg);
    if (!key) return { alg: s.alg, keyId: s.keyId, knownKey: false, verified: false, error: "keyId not in published key set" };
    try {
      const ok = verifyBiqPostQuantumSignature(s.alg, s.signature, digest, key.publicKey, context);
      return { alg: s.alg, keyId: s.keyId, knownKey: true, verified: ok };
    } catch (err) {
      return {
        alg: s.alg,
        keyId: s.keyId,
        knownKey: true,
        verified: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  const algs = new Set(results.filter((r) => r.verified).map((r) => r.alg));
  const allVerified =
    algs.has("ML-DSA-65") && algs.has("SLH-DSA-SHA2-128f") && results.every((r) => r.verified);
  return { results, allVerified };
}

/* -------------------------------------------------------------------------- */
/* report verification                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Verify a paid `/oracle/price/{symbol}` body locally.
 *
 * @param reportInput the response `data` (or the whole `{ data }` envelope)
 * @param keys        output of `parseBiqOracleKeys(await fetchBiqOracleKeys())`
 * @param options     `now` (unix seconds, default Date.now()/1000) and
 *                    `maxAgeSeconds` (default none: only `expiresAt` is enforced)
 */
export async function verifyBiqOracleReport(
  reportInput: unknown,
  keys: BiqOracleKeys,
  options: { now?: number; maxAgeSeconds?: number } = {},
): Promise<BiqOracleVerification> {
  const failures: string[] = [];
  const raw = unwrapData(reportInput);
  const r = isRecord(raw) ? raw : {};
  const rep = isRecord(r.report) ? r.report : {};
  const pq = isRecord(r.pq) ? r.pq : {};
  const meta = parseMeta(r.meta);
  const checkObj = isRecord(r.check) ? r.check : {};

  const digestHex = typeof r.digest === "string" ? r.digest : null;
  const pqDigestHex = typeof pq.digest === "string" ? pq.digest : null;
  const digestBinding = Boolean(digestHex && pqDigestHex && lower(digestHex) === lower(pqDigestHex) && hexToBytes(digestHex).length === 32);
  if (!digestBinding) failures.push("digest binding: report.digest and pq.digest differ or are not 32 bytes");

  const context = typeof pq.context === "string" ? pq.context : "";
  const contextMatches = context === keys.postQuantum.reportContext;
  if (!contextMatches) failures.push(`pq.context ${JSON.stringify(context)} !== reportContext ${JSON.stringify(keys.postQuantum.reportContext)}`);

  const digest = digestHex && hexToBytes(digestHex).length === 32 ? hexToBytes(digestHex) : null;

  // --- ECDSA: recover the signer from the EIP-712 digest -------------------
  let recovered: string | null = null;
  let ecdsaSignerMatches = false;
  if (digestHex && typeof r.signature === "string" && /^0x[0-9a-fA-F]{130}$/.test(r.signature)) {
    try {
      recovered = await recoverAddress({ hash: digestHex as `0x${string}`, signature: r.signature as `0x${string}` });
      ecdsaSignerMatches = lower(recovered) === lower(keys.ecdsa.signer) && lower(String(r.signer ?? "")) === lower(keys.ecdsa.signer);
    } catch (err) {
      failures.push(`ecdsa recovery threw: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    failures.push("ecdsa signature missing or not a 65-byte hex string");
  }
  if (!ecdsaSignerMatches && recovered) failures.push(`ecdsa signer ${recovered} does not match published signer ${keys.ecdsa.signer}`);

  // --- post-quantum: ML-DSA-65 + SLH-DSA-SHA2-128f over the same digest ----
  let pqResults: BiqOracleAlgorithmResult[] = [];
  let pqAll = false;
  if (digest && Array.isArray(pq.signatures)) {
    const sigs = pq.signatures.filter(isRecord).map((s) => ({
      alg: String(s.alg ?? ""),
      keyId: String(s.keyId ?? ""),
      signature: String(s.signature ?? ""),
    }));
    const out = verifyPqList(sigs, digest, keys, keys.postQuantum.reportContext);
    pqResults = out.results;
    pqAll = out.allVerified;
    for (const res of pqResults) if (!res.verified) failures.push(`${res.alg} signature failed (${res.error ?? "verify returned false"})`);
    if (!pqAll) failures.push("post-quantum set incomplete: need valid ML-DSA-65 and SLH-DSA-SHA2-128f");
  } else {
    failures.push("pq.signatures missing or digest invalid");
  }

  // --- value / price consistency -------------------------------------------
  const value = typeof rep.value === "string" ? Number(rep.value) : typeof rep.value === "number" ? rep.value : NaN;
  const decimals = typeof rep.decimals === "number" ? rep.decimals : typeof rep.decimals === "string" ? Number(rep.decimals) : NaN;
  const priceUsd = typeof r.priceUsd === "number" ? r.priceUsd : typeof r.priceUsd === "string" ? Number(r.priceUsd) : NaN;
  const valueMatchesPrice =
    Number.isFinite(value) && Number.isFinite(decimals) && decimals >= 0 && decimals <= 30 &&
    Number.isFinite(priceUsd) && Math.abs(value / 10 ** decimals - priceUsd) <= 1e-9;
  if (!valueMatchesPrice) failures.push("report.value / 10**decimals does not equal priceUsd");

  // --- network pinning -------------------------------------------------------
  const networkPinned =
    keys.chainId === 8453 && keys.network === "base" && r.chainId === 8453 && r.network === "base" &&
    typeof r.verifier === "string" && lower(r.verifier) === lower(keys.verifier) && keys.verifier !== "";
  if (!networkPinned) failures.push("network/verifier fields do not match the pinned Base mainnet keys");

  // --- freshness -------------------------------------------------------------
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const observedAt = toUnixSeconds(rep.observedAt);
  const expiresAt = toUnixSeconds(rep.expiresAt);
  let freshness: BiqOracleVerification["checks"]["freshness"] = "unknown";
  if (observedAt !== null && expiresAt !== null) {
    if (now >= expiresAt) freshness = "expired";
    else if (now < observedAt) freshness = "not-yet-valid";
    else if (options.maxAgeSeconds !== undefined && now - observedAt > options.maxAgeSeconds) freshness = "expired";
    else freshness = "fresh";
  }
  if (freshness !== "fresh") failures.push(`freshness: ${freshness} (now=${now}, observedAt=${observedAt}, expiresAt=${expiresAt})`);

  const verified = digestBinding && contextMatches && ecdsaSignerMatches && pqAll && valueMatchesPrice && networkPinned && freshness === "fresh";

  return {
    verified,
    scheme: keys.postQuantum.scheme || keys.scheme,
    digest: digestHex,
    symbol: typeof r.symbol === "string" ? r.symbol : null,
    feed: typeof r.feed === "string" ? r.feed : null,
    priceUsd: Number.isFinite(priceUsd) ? priceUsd : null,
    observedAt,
    expiresAt,
    ageSeconds: observedAt !== null ? now - observedAt : null,
    grade: typeof meta.grade === "string" ? meta.grade : null,
    decision: typeof checkObj.decision === "string" ? checkObj.decision : null,
    checks: {
      digestBinding,
      contextMatches,
      ecdsaSignerRecovered: recovered,
      ecdsaSignerMatches,
      postQuantum: pqResults,
      postQuantumAllVerified: pqAll,
      valueMatchesPrice,
      freshness,
      networkPinned,
    },
    failures,
  };
}

/* -------------------------------------------------------------------------- */
/* daily transparency log                                                     */
/* -------------------------------------------------------------------------- */

/** root = SHA-256 over the day's report digests, sorted and concatenated (32 bytes each). */
export function computeBiqOracleLogRoot(digests: readonly string[]): `0x${string}` {
  const parts = digests.map((d) => Buffer.from(hexToBytes(d))).sort(Buffer.compare);
  return bytesToHex(new Uint8Array(createHash("sha256").update(Buffer.concat(parts)).digest()));
}

/** Verify a free `GET /oracle/log/{YYYY-MM-DD}` body: recompute the root and check both PQ signatures. */
export function verifyBiqOracleDailyLog(logInput: unknown, keys: BiqOracleKeys): BiqOracleLogVerification {
  const failures: string[] = [];
  const raw = unwrapData(logInput);
  const l = isRecord(raw) ? raw : {};
  const reports = Array.isArray(l.reports) ? l.reports.filter(isRecord) : [];
  const rootSigs = isRecord(l.rootSignatures) ? l.rootSignatures : {};
  const digests = reports.map((rep) => String(rep.digest ?? ""));
  const publishedRoot = typeof l.root === "string" ? l.root : null;

  let rootComputed: string | null = null;
  let rootMatches = false;
  try {
    if (digests.length === 0 || digests.some((d) => !/^0x[0-9a-fA-F]{64}$/.test(d))) throw new Error("missing or malformed report digests");
    rootComputed = computeBiqOracleLogRoot(digests);
    rootMatches = publishedRoot !== null && lower(rootComputed) === lower(publishedRoot);
    if (!rootMatches) failures.push(`log root mismatch: computed ${rootComputed}, published ${publishedRoot}`);
  } catch (err) {
    failures.push(`log root: ${err instanceof Error ? err.message : String(err)}`);
  }

  const sigDigest = typeof rootSigs.digest === "string" ? rootSigs.digest : null;
  const digestBinding = Boolean(sigDigest && publishedRoot && lower(sigDigest) === lower(publishedRoot));
  if (!digestBinding) failures.push("rootSignatures.digest !== log.root");

  const context = typeof rootSigs.context === "string" ? rootSigs.context : "";
  const contextMatches = context === keys.postQuantum.logContext;
  if (!contextMatches) failures.push(`rootSignatures.context ${JSON.stringify(context)} !== logContext ${JSON.stringify(keys.postQuantum.logContext)}`);

  let pqResults: BiqOracleAlgorithmResult[] = [];
  let pqAll = false;
  if (sigDigest && /^0x[0-9a-fA-F]{64}$/.test(sigDigest) && Array.isArray(rootSigs.signatures)) {
    const sigs = rootSigs.signatures.filter(isRecord).map((s) => ({
      alg: String(s.alg ?? ""),
      keyId: String(s.keyId ?? ""),
      signature: String(s.signature ?? ""),
    }));
    const out = verifyPqList(sigs, hexToBytes(sigDigest), keys, keys.postQuantum.logContext);
    pqResults = out.results;
    pqAll = out.allVerified;
    for (const res of pqResults) if (!res.verified) failures.push(`log ${res.alg} signature failed (${res.error ?? "verify returned false"})`);
  } else {
    failures.push("rootSignatures.signatures missing or digest malformed");
  }

  const verified = rootMatches && digestBinding && contextMatches && pqAll;
  return {
    verified,
    day: typeof l.day === "string" ? l.day : null,
    complete: typeof l.complete === "boolean" ? l.complete : null,
    count: typeof l.count === "number" ? l.count : reports.length,
    rootComputed,
    rootPublished: publishedRoot,
    rootMatches,
    digestBinding,
    contextMatches,
    postQuantum: pqResults,
    postQuantumAllVerified: pqAll,
    failures,
  };
}

/* -------------------------------------------------------------------------- */
/* network helpers (keys + log are free; price costs $0.03)                   */
/* -------------------------------------------------------------------------- */

export interface BiqOracleFetchOptions {
  fetchImpl?: typeof globalThis.fetch;
  baseUrl?: string;
}

async function freeJson(path: string, options: BiqOracleFetchOptions = {}): Promise<unknown> {
  const base = (options.baseUrl ?? BIQ_BASE_URL).replace(/\/+$/, "");
  const f = options.fetchImpl ?? globalThis.fetch;
  const res = await f(`${base}${path}`, { method: "GET", headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Blockchain IQ ${path} returned HTTP ${res.status}`);
  return (await res.json()) as unknown;
}

/** Free: the published hybrid key set (ECDSA signer + PQ public keys + contexts). */
export async function fetchBiqOracleKeys(options: BiqOracleFetchOptions = {}): Promise<BiqOracleKeys> {
  return parseBiqOracleKeys(await freeJson("/oracle/keys", options));
}

/** Free: one UTC day's transparency log, ready for `verifyBiqOracleDailyLog`. */
export async function fetchBiqOracleDailyLog(day: string, options: BiqOracleFetchOptions = {}): Promise<BiqOracleDailyLog> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("day must be YYYY-MM-DD (UTC)");
  const raw = unwrapData(await freeJson(`/oracle/log/${day}`, options));
  return raw as BiqOracleDailyLog;
}

export interface BiqOraclePriceResult {
  response: BiqPaidResponse<BiqOracleReportEnvelope>;
  verification: BiqOracleVerification;
  /** The price only when every signature checked out; null otherwise. Never a number the agent may ignore. */
  verifiedPriceUsd: number | null;
}

/**
 * Buy one signed price ($0.03 USDC on Base) and verify it locally.
 * Throws when the paid response does not verify, so an agent cannot use an
 * unverified oracle number by accident.
 */
export async function biqOraclePrice(
  symbol: BiqOracleSymbol,
  options: BiqPaidFetchOptions & { keys?: BiqOracleKeys; now?: number; maxAgeSeconds?: number } = {},
): Promise<BiqOraclePriceResult> {
  if (!(BIQ_ORACLE_SYMBOLS as readonly string[]).includes(symbol)) {
    throw new Error(`unsupported oracle symbol ${JSON.stringify(symbol)}; use one of ${BIQ_ORACLE_SYMBOLS.join(", ")}`);
  }
  const response = await biqPaidGet<BiqOracleReportEnvelope>(`/oracle/price/${symbol}`, options);
  const keys = options.keys ?? (await fetchBiqOracleKeys({ fetchImpl: options.fetchImpl, baseUrl: options.baseUrl }));
  const verification = await verifyBiqOracleReport(response.data, keys, { now: options.now, maxAgeSeconds: options.maxAgeSeconds });
  if (!verification.verified) {
    throw new Error(`oracle report for ${symbol} did not verify: ${verification.failures.join("; ")}`);
  }
  return { response, verification, verifiedPriceUsd: verification.priceUsd };
}

/* -------------------------------------------------------------------------- */
/* AI SDK tool: buy a signed price and refuse to return it unverified         */
/* -------------------------------------------------------------------------- */

/**
 * A fourth, opt-in AI SDK tool: `biqSignedOraclePrice({ symbol })` pays $0.03
 * for `GET /oracle/price/{symbol}`, verifies the hybrid attestation locally
 * (ECDSA + ML-DSA-65 + SLH-DSA-SHA2-128f + freshness + price consistency) and
 * only then hands the model a number. On any verification failure the tool
 * throws, so the AI SDK reports a tool error instead of a usable price.
 *
 * Kept separate from `createBiqTools()` so the original three-tool surface
 * (and its tests) is unchanged; spread it into the same `tools` object:
 *
 *   const tools = { ...createBiqTools(), ...createBiqOracleTool() };
 */
export function createBiqOracleTool(
  options: BiqPaidFetchOptions & { keys?: BiqOracleKeys; now?: number; maxAgeSeconds?: number } = {},
) {
  return {
    biqSignedOraclePrice: tool({
      description:
        "Buy Blockchain IQ's signed oracle price over x402 for $0.03 USDC on Base and verify it locally: ECDSA signer recovery over the EIP-712 digest plus ML-DSA-65 and SLH-DSA-SHA2-128f post-quantum signatures with the seller's published context, freshness window and value==priceUsd consistency. Symbols: WETH, cbXRP, cbBTC, cbETH. Returns the verified price, the attestation verdict and the settlement transaction. Throws if any signature fails.",
      inputSchema: z.object({ symbol: z.enum(BIQ_ORACLE_SYMBOLS) }),
      execute: async ({ symbol }: { symbol: BiqOracleSymbol }) => {
        const result = await biqOraclePrice(symbol, options);
        return {
          ...result.response,
          verification: result.verification,
          verifiedPriceUsd: result.verifiedPriceUsd,
        };
      },
    }),
  };
}
