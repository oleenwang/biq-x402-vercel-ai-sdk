/**
 * Offline tests for the Blockchain IQ Signed Oracle verifier.
 *
 * The fixtures in fixtures/oracle/ are a real captured response from
 * GET /api/x402/v1/oracle/price/cbBTC (paid, $0.03, 2026-12-18) plus the free
 * /oracle/keys and /oracle/log/2026-12-18 bodies. No network, no key, no USDC:
 * everything below is pure local cryptography.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  BIQ_ORACLE_SYMBOLS,
  computeBiqOracleLogRoot,
  parseBiqOracleKeys,
  verifyBiqOracleDailyLog,
  verifyBiqOracleReport,
} from "../src/biq-oracle.ts";

const read = (name: string) => readFileSync(new URL(`../fixtures/oracle/${name}`, import.meta.url), "utf8");
const keysJson: unknown = JSON.parse(read("keys.json"));
const reportJson: unknown = JSON.parse(read("price-cbbtc.json"));
const logJson: unknown = JSON.parse(read("log-2026-12-18.json"));

const keys = parseBiqOracleKeys(keysJson);
// A fixed "now" INSIDE the report's validity window (observedAt .. expiresAt).
const NOW = 1797570000;

type Mutable = Record<string, any>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/* ------------------------------ keys fixture ------------------------------ */

test("keys: the published hybrid key set parses and carries both PQ algorithms", async () => {
  assert.equal(keys.scheme, "biq-oracle-hybrid-v1");
  assert.equal(keys.network, "base");
  assert.equal(keys.chainId, 8453);
  assert.equal(keys.verifier.toLowerCase(), "0x1ab62916a7978d7d700930bc9176533ce16bd330");
  assert.deepEqual(keys.ecdsa, { alg: "ECDSA secp256k1 (EIP-712)", signer: "0x92AACe6225d11efCa7eCc47e247C588C8B4Ef681" });
  assert.equal(keys.postQuantum.reportContext, "BIQ Oracle report v1");
  assert.equal(keys.postQuantum.logContext, "BIQ Oracle daily log v1");
  assert.deepEqual(keys.postQuantum.keys.map((k) => k.alg).sort(), ["ML-DSA-65", "SLH-DSA-SHA2-128f"]);
  // ML-DSA-65 public key is 1952 bytes; SLH-DSA-SHA2-128f is 32 bytes (base64 decoded).
  const lens = Object.fromEntries(keys.postQuantum.keys.map((k) => [k.alg, Buffer.from(k.publicKey, "base64").length]));
  assert.deepEqual(lens, { "ML-DSA-65": 1952, "SLH-DSA-SHA2-128f": 32 });
});

/* -------------------------- the real captured report ---------------------- */

test("report: the real paid capture verifies — ECDSA signer, ML-DSA-65, SLH-DSA-SHA2-128f, freshness, price", async () => {
  const v = await verifyBiqOracleReport(reportJson, keys, { now: NOW });
  assert.equal(v.verified, true, v.failures.join("; "));
  assert.equal(v.symbol, "cbBTC");
  assert.equal(v.feed, "BIQ_PRICE_BASE:cbBTC/USD");
  assert.equal(v.priceUsd, 45173.29105);
  assert.equal(v.grade, "A");
  assert.equal(v.decision, "sign");
  assert.equal(v.checks.digestBinding, true);
  assert.equal(v.checks.contextMatches, true);
  assert.equal(v.checks.ecdsaSignerMatches, true);
  assert.equal(v.checks.ecdsaSignerRecovered?.toLowerCase(), keys.ecdsa.signer.toLowerCase());
  assert.equal(v.checks.postQuantumAllVerified, true);
  assert.equal(v.checks.postQuantum.length, 2);
  assert.ok(v.checks.postQuantum.every((r) => r.verified && r.knownKey));
  assert.equal(v.checks.valueMatchesPrice, true);
  assert.equal(v.checks.networkPinned, true);
  assert.equal(v.checks.freshness, "fresh");
  assert.deepEqual(v.failures, []);
  assert.equal(v.digest, "0xd0047a2be6ab024fd291c01e02799f14c66db7baeffdf035c32f08014f6569ea");
});

test("report: every symbol the oracle serves is pinned by the module", async () => {
  assert.deepEqual([...BIQ_ORACLE_SYMBOLS], ["WETH", "cbXRP", "cbBTC", "cbETH"]);
});

/* ----------------------------- negative cases ----------------------------- */

test("report: tampering with the digest breaks the binding and all signature checks", async () => {
  const bad = clone(reportJson) as Mutable;
  const d = bad.data.digest as string;
  bad.data.digest = d.slice(0, -1) + (d.endsWith("0") ? "1" : "0");
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.digestBinding, false);
  assert.ok(v.failures.some((f) => f.includes("digest binding")));
});

test("report: flipping one bit of the digest (both copies) fails ECDSA recovery AND both PQ checks", async () => {
  const bad = clone(reportJson) as Mutable;
  const orig = bad.data.digest as string;
  const flipped = "0x" + (parseInt(orig.slice(2, 3), 16) ^ 1).toString(16) + orig.slice(3);
  bad.data.digest = flipped;
  bad.data.pq.digest = flipped;
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.ecdsaSignerMatches, false);
  assert.equal(v.checks.postQuantumAllVerified, false);
  assert.ok(v.checks.postQuantum.every((r) => r.verified === false));
});

test("report: tampered priceUsd is rejected even though the signatures are untouched", async () => {
  const bad = clone(reportJson) as Mutable;
  bad.data.priceUsd = 99999;
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.valueMatchesPrice, false);
  assert.equal(v.checks.postQuantumAllVerified, true);
});

test("report: a tampered value in report.value breaks the price consistency check", async () => {
  const bad = clone(reportJson) as Mutable;
  bad.data.report.value = "9999999999999";
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.valueMatchesPrice, false);
});

test("report: expired reports are not accepted", async () => {
  const v = await verifyBiqOracleReport(reportJson, keys, { now: 1797684604 });
  assert.equal(v.verified, false);
  assert.equal(v.checks.freshness, "expired");
});

test("report: a report observed in the future is not accepted", async () => {
  const v = await verifyBiqOracleReport(reportJson, keys, { now: 1797554999 });
  assert.equal(v.verified, false);
  assert.equal(v.checks.freshness, "not-yet-valid");
});

test("report: maxAgeSeconds can tighten freshness beyond expiresAt", async () => {
  const v = await verifyBiqOracleReport(reportJson, keys, { now: NOW, maxAgeSeconds: 60 });
  assert.equal(v.verified, false);
  assert.equal(v.checks.freshness, "expired");
});

test("report: a different ECDSA signer in the key set is rejected", async () => {
  const other = clone(keys) as Mutable;
  other.ecdsa.signer = "0x000000000000000000000000000000000000dEaD";
  const v = await verifyBiqOracleReport(reportJson, other as typeof keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.ecdsaSignerMatches, false);
});

test("report: a different context string is rejected before any PQ verify", async () => {
  const other = clone(keys) as Mutable;
  other.postQuantum.reportContext = "BIQ Oracle report v2";
  const v = await verifyBiqOracleReport(reportJson, other as typeof keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.contextMatches, false);
  assert.equal(v.checks.postQuantumAllVerified, false);
});

test("report: an unknown keyId is reported as unknownKey, not trusted", async () => {
  const bad = clone(reportJson) as Mutable;
  bad.data.pq.signatures[0].keyId = "deadbeefdeadbeefdeadbeefdeadbeef";
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.postQuantum[0].knownKey, false);
  assert.equal(v.checks.postQuantumAllVerified, false);
});

test("report: flipping a byte of the SLH-DSA signature is rejected", async () => {
  const bad = clone(reportJson) as Mutable;
  const s = bad.data.pq.signatures.find((x: Mutable) => x.alg === "SLH-DSA-SHA2-128f");
  const buf = Buffer.from(s.signature, "base64");
  buf[0] ^= 0xff;
  s.signature = buf.toString("base64");
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.postQuantumAllVerified, false);
});

test("report: dropping one PQ algorithm is rejected (both are required)", async () => {
  const bad = clone(reportJson) as Mutable;
  bad.data.pq.signatures = bad.data.pq.signatures.filter((x: Mutable) => x.alg === "ML-DSA-65");
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.postQuantumAllVerified, false);
});

test("report: a wrong chain or verifier is rejected", async () => {
  const bad = clone(reportJson) as Mutable;
  bad.data.chainId = 1;
  const v = await verifyBiqOracleReport(bad, keys, { now: NOW });
  assert.equal(v.verified, false);
  assert.equal(v.checks.networkPinned, false);
});

/* ------------------------------ daily log --------------------------------- */

test("daily log: root recomputation + both PQ signatures verify on the real 2026-12-18 log", async () => {
  const v = verifyBiqOracleDailyLog(logJson, keys);
  assert.equal(v.verified, true, v.failures.join("; "));
  assert.equal(v.day, "2026-12-18");
  assert.equal(v.count, 1);
  assert.equal(v.rootMatches, true);
  assert.equal(v.digestBinding, true);
  assert.equal(v.contextMatches, true);
  assert.equal(v.postQuantum.length, 2);
  assert.ok(v.postQuantum.every((r) => r.verified));
  assert.equal(v.rootComputed, "0x831f06b1621401adaf04c0d453cc4a3dd7b26b3801437bd40fa821af684e5585");
});

test("daily log: root is SHA-256 over sorted, concatenated digests (order independent)", async () => {
  const a = "0x" + "11".repeat(32);
  const b = "0x" + "22".repeat(32);
  assert.equal(computeBiqOracleLogRoot([a, b]), computeBiqOracleLogRoot([b, a]));
  const expected = "0x" + createHash("sha256").update(Buffer.concat([Buffer.from("11".repeat(32), "hex"), Buffer.from("22".repeat(32), "hex")])).digest("hex");
  assert.equal(computeBiqOracleLogRoot([a, b]), expected);
  assert.notEqual(computeBiqOracleLogRoot([a, b]), computeBiqOracleLogRoot([a]));
});

test("daily log: a tampered report digest breaks the root match", async () => {
  const bad = clone(logJson) as Mutable;
  bad.data.reports[0].value = "1";
  // changing value alone does not change the digest list; change the digest instead
  const d = bad.data.reports[0].digest as string;
  bad.data.reports[0].digest = d.slice(0, -1) + (d.endsWith("0") ? "1" : "0");
  const v = verifyBiqOracleDailyLog(bad, keys);
  assert.equal(v.verified, false);
  assert.equal(v.rootMatches, false);
});

test("daily log: a tampered root signature is rejected", async () => {
  const bad = clone(logJson) as Mutable;
  const buf = Buffer.from(bad.data.rootSignatures.signatures[0].signature, "base64");
  buf[5] ^= 0xff;
  bad.data.rootSignatures.signatures[0].signature = buf.toString("base64");
  const v = verifyBiqOracleDailyLog(bad, keys);
  assert.equal(v.verified, false);
  assert.equal(v.postQuantumAllVerified, false);
});

test("daily log: the logContext is different from the reportContext", async () => {
  assert.notEqual(keys.postQuantum.logContext, keys.postQuantum.reportContext);
  const bad = clone(logJson) as Mutable;
  bad.data.rootSignatures.context = "BIQ Oracle report v1";
  const v = verifyBiqOracleDailyLog(bad, keys);
  assert.equal(v.verified, false);
  assert.equal(v.contextMatches, false);
});
