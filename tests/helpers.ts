/**
 * Shared fixtures for the offline test suite.
 *
 * Nothing here talks to Blockchain IQ or any facilitator: a throwaway random
 * key signs a challenge issued by a localhost HTTP server. No funded wallet,
 * no real network, no USDC.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { BIQ_BASE_NETWORK, BIQ_BASE_PAY_TO, BASE_USDC } from "../src/biq-x402.ts";

/** A synthetic settlement hash used only by the localhost mock. */
export const TEST_TX = `0x${"ab".repeat(32)}`;
export const OTHER_ADDRESS = "0x000000000000000000000000000000000000dEaD";

export interface Requirement {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: Record<string, unknown>;
}

/** The Base USDC rail exactly as Blockchain IQ advertised it on 2026-12-17. */
export function baseRequirement(overrides: Partial<Requirement> = {}): Requirement {
  return {
    scheme: "exact",
    network: BIQ_BASE_NETWORK,
    amount: "10000",
    asset: BASE_USDC,
    payTo: BIQ_BASE_PAY_TO,
    maxTimeoutSeconds: 300,
    extra: { name: "USD Coin", version: "2" },
    ...overrides,
  };
}

/** Encode a v2 PAYMENT-REQUIRED header (base64 JSON), as a 402 seller would. */
export function requiredHeader(accepts: Requirement[] = [baseRequirement()], resourceUrl = "https://example.test/resource"): string {
  return Buffer.from(
    JSON.stringify({
      x402Version: 2,
      error: "Payment required (offline mock)",
      resource: { url: resourceUrl, description: "offline test resource", mimeType: "application/json" },
      accepts,
    }),
    "utf8",
  ).toString("base64");
}

/** Encode a PAYMENT-RESPONSE receipt header (base64 JSON). */
export function receiptHeader(receipt: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(receipt), "utf8").toString("base64");
}

/** A successful settlement receipt in the shape BIQ / x402 v2 returns. */
export function successReceipt(transaction: string = TEST_TX, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { success: true, payer: "0x0000000000000000000000000000000000000001", transaction, network: BIQ_BASE_NETWORK, ...overrides };
}

export interface RecordedRequest {
  method: string;
  url: string;
  paymentSignature: string | null;
}

export interface MockServer {
  url: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

/** Start a localhost server that records every request it receives. */
export async function startMock(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, index: number) => void,
): Promise<MockServer> {
  const requests: RecordedRequest[] = [];
  const server = http.createServer((req, res) => {
    const index = requests.length;
    requests.push({ method: req.method ?? "", url: req.url ?? "", paymentSignature: (req.headers["payment-signature"] as string | undefined) ?? null });
    handler(req, res, index);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

/** Read a PAYMENT-SIGNATURE header sent by the client (base64 JSON in x402 v2). */
export function decodeSignedHeader(header: string | null): Record<string, any> {
  if (!header) throw new Error("expected a PAYMENT-SIGNATURE header");
  return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Record<string, any>;
}
