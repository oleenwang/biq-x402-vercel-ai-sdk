/**
 * Free, read-only demo of all three paid resources — spends nothing.
 *
 *   npm run demo
 *
 * For each BIQ resource this makes ONE ordinary GET with no payment header and
 * no private key. A live x402 v2 seller answers 402 with a base64
 * PAYMENT-REQUIRED challenge. The script decodes that challenge, checks the
 * Base USDC rail (scheme, network, asset, payTo, price) and prints what an
 * agent would have to pay. It never signs anything, never calls a facilitator
 * and never sends PAYMENT-SIGNATURE. Needs network; no wallet.
 */
import { BASE_USDC, BIQ_BASE_NETWORK, BIQ_BASE_PAY_TO, BIQ_BASE_URL } from "../src/biq-x402.ts";

interface ExpectedResource {
  tool: string;
  path: string;
  amountAtomic: string;
}

/** List prices captured from the live Base rail on 2026-12-17. */
const RESOURCES: readonly ExpectedResource[] = [
  { tool: "biqMarketBrief", path: "/brief", amountAtomic: "10000" },
  { tool: "biqStablecoinSupply", path: "/stablecoins", amountAtomic: "20000" },
  { tool: "biqEventRisk", path: "/event-risk", amountAtomic: "50000" },
];

interface Accept {
  scheme?: string;
  network?: string;
  amount?: string;
  asset?: string;
  payTo?: string;
}

interface Challenge {
  x402Version?: number;
  accepts?: Accept[];
}

function usd(atomic: string): string {
  return `$${(Number(atomic) / 1_000_000).toFixed(2)}`;
}

let failures = 0;
console.log("Free x402 demo — Blockchain IQ (unpaid GETs only; no wallet, no key, no USDC)");
console.log(`Base URL: ${BIQ_BASE_URL}\n`);

for (const resource of RESOURCES) {
  const url = `${BIQ_BASE_URL}${resource.path}`;
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(25_000) });
    const body = (await response.text()).slice(0, 300);
    const header = response.headers.get("payment-required");
    console.log(`GET ${url}`);
    console.log(`  HTTP ${response.status} ${response.statusText}`);
    console.log(`  tool           ${resource.tool}`);
    if (response.status !== 402 || !header) {
      console.error(`  FAIL: expected HTTP 402 with a PAYMENT-REQUIRED header; got HTTP ${response.status}. Body: ${body}`);
      failures += 1;
      continue;
    }
    let challenge: Challenge;
    try {
      challenge = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Challenge;
    } catch {
      console.error("  FAIL: PAYMENT-REQUIRED is not base64-encoded JSON.");
      failures += 1;
      continue;
    }
    const accepts = Array.isArray(challenge.accepts) ? challenge.accepts : [];
    const base = accepts.find((a) => a.network === BIQ_BASE_NETWORK);
    console.log(`  x402Version    ${String(challenge.x402Version)}`);
    console.log(`  accepts        ${accepts.length} rail(s): ${accepts.map((a) => String(a.network)).join(", ") || "(none)"}`);
    if (!base) {
      console.error(`  FAIL: no ${BIQ_BASE_NETWORK} rail offered.`);
      failures += 1;
      continue;
    }
    console.log(`  Base rail      ${base.scheme} | ${base.network} | amount=${base.amount} atomic (${usd(String(base.amount ?? "0"))})`);
    console.log(`                 asset=${base.asset}`);
    console.log(`                 payTo=${base.payTo}`);
    const problems: string[] = [];
    if (challenge.x402Version !== 2) problems.push(`x402Version is ${String(challenge.x402Version)}, expected 2`);
    if (base.scheme !== "exact") problems.push(`scheme is ${String(base.scheme)}, expected exact`);
    if (base.amount !== resource.amountAtomic) problems.push(`amount is ${String(base.amount)}, expected ${resource.amountAtomic}`);
    if (base.asset?.toLowerCase() !== BASE_USDC.toLowerCase()) problems.push("asset is not USDC on Base");
    if (base.payTo?.toLowerCase() !== BIQ_BASE_PAY_TO.toLowerCase()) problems.push("payTo is not the expected BIQ Base address");
    if (problems.length > 0) {
      console.error(`  FAIL: ${problems.join("; ")}`);
      failures += 1;
      continue;
    }
    console.log(`  OK: ${resource.tool} would cost ${usd(resource.amountAtomic)} on Base via x402 v2. No payment was made.\n`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL: ${url}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

if (failures > 0) {
  console.error(`DEMO FAILED: ${failures} of ${RESOURCES.length} resources did not match the expected x402 v2 Base USDC challenge.`);
  process.exitCode = 1;
} else {
  console.log(`Summary: ${RESOURCES.length}/${RESOURCES.length} resources returned live HTTP 402 x402 v2 challenges with the expected Base USDC prices.`);
  console.log("Every request above was a single unpaid GET: no BIQ_PRIVATE_KEY was read, no PAYMENT-SIGNATURE was sent, no USDC moved.");
}
