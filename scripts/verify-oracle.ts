/**
 * Offline verification of a captured Blockchain IQ Signed Oracle response.
 * No network, no key, no USDC: it re-checks the ECDSA signer, the ML-DSA-65
 * and SLH-DSA-SHA2-128f signatures, the price consistency and freshness of
 * the bundled real capture (fixtures/oracle/*.json, 2026-12-18).
 *
 *   pnpm oracle:verify
 *
 * Exit code 0 only when every check passes.
 */
import { readFileSync } from "node:fs";
import { parseBiqOracleKeys, verifyBiqOracleDailyLog, verifyBiqOracleReport } from "../src/biq-oracle.ts";

const load = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/oracle/${name}`, import.meta.url), "utf8")) as unknown;
const keys = parseBiqOracleKeys(load("keys.json"));
const report = load("price-cbbtc.json");
const log = load("log-2026-12-18.json");

// Pin "now" inside the captured report's validity window so the check is
// reproducible forever; pass BIQ_NOW=<unix seconds> to use another instant.
const now = Number(process.env.BIQ_NOW ?? 1797570000);
const v = await verifyBiqOracleReport(report, keys, { now });
const lv = verifyBiqOracleDailyLog(log, keys);

console.log("Blockchain IQ Signed Oracle — offline verification (no network, no key, no USDC)");
console.log(`scheme        ${v.scheme}`);
console.log(`symbol/feed   ${v.symbol} / ${v.feed}`);
console.log(`priceUsd      ${v.priceUsd}`);
console.log(`observedAt    ${v.observedAt}   expiresAt ${v.expiresAt}   checked at ${now}`);
console.log(`digest        ${v.digest}`);
console.log(`ECDSA signer  ${v.checks.ecdsaSignerRecovered}  matches published signer: ${v.checks.ecdsaSignerMatches}`);
for (const r of v.checks.postQuantum) console.log(`PQ ${r.alg.padEnd(20)} keyId ${r.keyId}  verified: ${r.verified}`);
console.log(`freshness     ${v.checks.freshness}   value/10^decimals == priceUsd: ${v.checks.valueMatchesPrice}`);
console.log(`VERDICT       ${v.verified ? "VERIFIED" : "REJECTED"}${v.failures.length ? " — " + v.failures.join("; ") : ""}`);
console.log(`daily log     ${lv.day} count=${lv.count} rootMatches=${lv.rootMatches} pq=${lv.postQuantumAllVerified} -> ${lv.verified ? "VERIFIED" : "REJECTED"}`);
if (!v.verified || !lv.verified) process.exit(1);
