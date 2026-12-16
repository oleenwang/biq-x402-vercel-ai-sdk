/**
 * Unpaid probe: checks that the Blockchain IQ endpoint is live and returns a
 * well-formed x402 v2 challenge. Spends nothing, needs no key.
 *
 *   npm run probe
 */
import { BIQ_BASE_NETWORK, BIQ_BASE_PAY_TO, BIQ_BASE_URL, BASE_USDC } from "../src/biq-x402.ts";

const url = `${BIQ_BASE_URL}/brief`;
const response = await fetch(url, { headers: { Accept: "application/json" } });
const body = await response.text();
const header = response.headers.get("payment-required") ?? response.headers.get("PAYMENT-REQUIRED");
console.log(`GET ${url}`);
console.log(`HTTP ${response.status} ${response.statusText}`);
console.log(`body: ${body}`);
if (response.status !== 402 || !header) {
  console.error("Expected HTTP 402 with a PAYMENT-REQUIRED header.");
  process.exit(1);
}
const challenge = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as {
  x402Version?: number;
  accepts?: Array<{ scheme?: string; network?: string; amount?: string; asset?: string; payTo?: string }>;
};
const base = challenge.accepts?.find((a) => a.network === BIQ_BASE_NETWORK);
console.log(`x402Version: ${challenge.x402Version}`);
console.log(`accepts: ${challenge.accepts?.length ?? 0} rail(s)`);
console.log(`base rail: ${JSON.stringify(base)}`);
if (!base || base.scheme !== "exact" || base.amount !== "10000" || base.asset?.toLowerCase() !== BASE_USDC.toLowerCase() || base.payTo?.toLowerCase() !== BIQ_BASE_PAY_TO.toLowerCase()) {
  console.error("Base rail does not match the expected $0.01 exact USDC challenge.");
  process.exit(1);
}
console.log("OK: live x402 v2 $0.01 exact USDC-on-Base challenge for /brief.");
