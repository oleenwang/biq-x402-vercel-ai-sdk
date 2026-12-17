/**
 * Offline fixtures for the agent-loop demo and its tests.
 *
 * Everything here is EXAMPLE DATA served by a throwaway localhost HTTP server
 * that speaks the x402 v2 wire protocol (402 + PAYMENT-REQUIRED -> signed retry
 * -> 200 + PAYMENT-RESPONSE). It never contacts Blockchain IQ, a facilitator or
 * a funded wallet. The response shapes follow the public Blockchain IQ catalog
 * examples, but every figure and every transaction hash is synthetic and is
 * labelled as such. Transaction hashes here are NOT on-chain transactions.
 */
import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { BASE_USDC, BIQ_BASE_NETWORK, BIQ_BASE_PAY_TO } from "./biq-x402.ts";

export const OFFLINE_FIXTURE_NOTE =
  "Offline example fixture served by the localhost mock seller - not live Blockchain IQ data.";

/** Documented public list prices (same as the live Base rails checked on 2026-12-17). */
export const MOCK_RESOURCES = {
  "/brief": { tool: "biqMarketBrief", amountAtomic: "10000", priceLabel: "$0.01", listPriceUsd: 0.01 },
  "/stablecoins": { tool: "biqStablecoinSupply", amountAtomic: "20000", priceLabel: "$0.02", listPriceUsd: 0.02 },
  "/event-risk": { tool: "biqEventRisk", amountAtomic: "50000", priceLabel: "$0.05", listPriceUsd: 0.05 },
} as const;

export type MockResourcePath = keyof typeof MOCK_RESOURCES;

/**
 * A deterministic, clearly synthetic bytes32 "transaction hash". It is a
 * SHA-256 of a domain-separated label, not a Base transaction.
 */
export function syntheticTx(path: string): `0x${string}` {
  const digest = createHash("sha256").update(`biq-offline-mock-settlement:v1:${path}`).digest("hex");
  return `0x${digest}`;
}

/** Offline example payloads. Each carries `fixture: true` and `note` so no consumer mistakes it for live data. */
export const OFFLINE_FIXTURES: Record<MockResourcePath, Record<string, unknown>> = {
  "/brief": {
    source: "Blockchain IQ",
    disclaimer: "Market data and analysis, not investment advice.",
    terms: "https://www.blockchainiq.co/terms",
    fixture: true,
    note: OFFLINE_FIXTURE_NOTE,
    data: {
      asOf: "2026-12-17T03:00:00.000Z",
      coins: [
        { coinId: "bitcoin", symbol: "btc", price: 42873.52, change24h: -4.95, change7d: -6.21, change30d: 2.12, marketCapRank: 1, priceSource: "biq" },
        { coinId: "ethereum", symbol: "eth", price: 1284.36, change24h: -5.14, change7d: -8.02, change30d: 1.37, marketCapRank: 2, priceSource: "biq" },
        { coinId: "solana", symbol: "sol", price: 83.41, change24h: -3.37, change7d: -4.25, change30d: 6.9, marketCapRank: 6, priceSource: "biq" },
        { coinId: "xrp", symbol: "xrp", price: 1.84, change24h: -1.2, change7d: -2.8, change30d: 4.4, marketCapRank: 5, priceSource: "biq" },
      ],
      events: [
        { date: "2026-12-17", time: "08:15", title: "ECB rate decision", category: "Monetary", importance: 3 },
        { date: "2026-12-18", time: "08:30", title: "Consumer Price Index (CPI)", category: "Macro", importance: 3 },
        { date: "2026-12-18", time: "TBD", title: "Bank of Japan rate decision", category: "Monetary", importance: 3 },
      ],
      flags: [
        "3 high-importance events in the next 48h: ECB rate decision (2026-12-17); Consumer Price Index (CPI) (2026-12-18); Bank of Japan rate decision (2026-12-18)",
      ],
      flagCount: 1,
      eventCount: 3,
    },
  },
  "/stablecoins": {
    source: "Blockchain IQ",
    disclaimer: "Market data and analysis, not investment advice.",
    terms: "https://www.blockchainiq.co/terms",
    fixture: true,
    note: OFFLINE_FIXTURE_NOTE,
    count: 5,
    classes:
      "Example fixture. Amounts are token units: USDC in dollars, EURC in euros as minted (no FX conversion).",
    data: [
      {
        chain: "ethereum",
        token: "USDC",
        contract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
        asOfDay: "2026-12-16",
        asOfBlock: 24000111,
        asOfTime: "2026-12-16T23:59:59.000Z",
        totalSupply: 24100000000,
        supplyChange: { d1: 12500000, d7: -48200000, d30: 315000000 },
        netIssuance7d: { cctpV1: 95000000, cctpV2: 41000000, gateway: 12000000, unlabelled: -196200000 },
        completeDays7d: 7,
        mints7d: 18100,
        burns7d: 16620,
        paused: false,
        implementation: "0x2ce6311ddae708829bc0784c967b7d77d19fd779",
        lastUpgradeAt: "2023-12-14T18:34:07.000Z",
        roles: { masterMinter: "0x2230393edad0299b7e7b59f20aa856cd1bed52e1", blacklister: "0x1f2e3a640175d20ac31ed523b6733b977173e277", pauser: "0xd3571b3bc51cecff49194ad67afffc648d5e07b4", owner: "0x3abd6f64a422225e61e435bae41db12096106df7" },
        blacklist: { current: 341, complete: true, adds30d: 6, removes30d: 1 },
        lastControlEvent: { type: "MinterConfigured", block: 23999110, time: "2026-12-16T21:10:03.000Z", tx: "0x1111111111111111111111111111111111111111111111111111111111111111", subject: "0x880ad1d79c50f9fa0050cddad139e52e06b9c725" },
        historyFrom: "2023-08-18",
        openGaps: 0,
        refreshedAt: "2026-12-17T01:16:14.106Z",
      },
      {
        chain: "base",
        token: "USDC",
        contract: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
        asOfDay: "2026-12-16",
        asOfBlock: 24000222,
        asOfTime: "2026-12-16T23:59:59.000Z",
        totalSupply: 4404196677.18,
        supplyChange: { d1: 12780680.9, d7: -1642516.69, d30: 165950306.26 },
        netIssuance7d: { cctpV1: 106096655.28, cctpV2: 51937268.78, gateway: 17621254.51, unlabelled: -177297695.26 },
        completeDays7d: 7,
        mints7d: 28546,
        burns7d: 20737,
        paused: false,
        implementation: "0x2ce6311ddae708829bc0784c967b7d77d19fd779",
        lastUpgradeAt: "2023-12-14T18:34:07.000Z",
        roles: { masterMinter: "0x2230393edad0299b7e7b59f20aa856cd1bed52e1", blacklister: "0x1f2e3a640175d20ac31ed523b6733b977173e277", pauser: "0xd3571b3bc51cecff49194ad67afffc648d5e07b4", owner: "0x3abd6f64a422225e61e435bae41db12096106df7" },
        blacklist: { current: 503, complete: true, adds30d: 11, removes30d: 0 },
        lastControlEvent: { type: "MinterConfigured", block: 23999328, time: "2026-12-16T22:00:03.000Z", tx: "0x2222222222222222222222222222222222222222222222222222222222222222", subject: "0x880ad1d79c50f9fa0050cddad139e52e06b9c725" },
        historyFrom: "2023-08-18",
        openGaps: 0,
        refreshedAt: "2026-12-17T01:16:14.106Z",
      },
      {
        chain: "arbitrum",
        token: "USDC",
        contract: "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        asOfDay: "2026-12-16",
        asOfBlock: 39900111,
        asOfTime: "2026-12-16T23:59:59.000Z",
        totalSupply: 1850000000,
        supplyChange: { d1: 3100000, d7: 18400000, d30: 72000000 },
        netIssuance7d: { cctpV1: 30000000, cctpV2: 12000000, gateway: 3900000, unlabelled: -27500000 },
        completeDays7d: 7,
        mints7d: 8200,
        burns7d: 7900,
        paused: false,
        implementation: "0x2ce6311ddae708829bc0784c967b7d77d19fd779",
        lastUpgradeAt: "2023-12-14T18:34:07.000Z",
        roles: { masterMinter: "0x2230393edad0299b7e7b59f20aa856cd1bed52e1", blacklister: "0x1f2e3a640175d20ac31ed523b6733b977173e277", pauser: "0xd3571b3bc51cecff49194ad67afffc648d5e07b4", owner: "0x3abd6f64a422225e61e435bae41db12096106df7" },
        blacklist: { current: 27, complete: true, adds30d: 1, removes30d: 0 },
        lastControlEvent: { type: "MinterConfigured", block: 39899900, time: "2026-12-16T18:04:11.000Z", tx: "0x3333333333333333333333333333333333333333333333333333333333333333", subject: "0x880ad1d79c50f9fa0050cddad139e52e06b9c725" },
        historyFrom: "2023-08-18",
        openGaps: 0,
        refreshedAt: "2026-12-17T01:16:14.106Z",
      },
      {
        chain: "ethereum",
        token: "EURC",
        contract: "0x1abaea1f7c830bd89acc67ec4af516284b1bc33c",
        asOfDay: "2026-12-16",
        asOfBlock: 24000111,
        asOfTime: "2026-12-16T23:59:59.000Z",
        totalSupply: 310000000,
        supplyChange: { d1: 420000, d7: 2600000, d30: 14800000 },
        netIssuance7d: { cctpV1: 3100000, cctpV2: 900000, gateway: 300000, unlabelled: -1700000 },
        completeDays7d: 7,
        mints7d: 410,
        burns7d: 330,
        paused: false,
        implementation: "0x2ce6311ddae708829bc0784c967b7d77d19fd779",
        lastUpgradeAt: "2023-12-14T18:34:07.000Z",
        roles: { masterMinter: "0x2230393edad0299b7e7b59f20aa856cd1bed52e1", blacklister: "0x1f2e3a640175d20ac31ed523b6733b977173e277", pauser: "0xd3571b3bc51cecff49194ad67afffc648d5e07b4", owner: "0x3abd6f64a422225e61e435bae41db12096106df7" },
        blacklist: { current: 4, complete: true, adds30d: 0, removes30d: 0 },
        lastControlEvent: { type: "MinterConfigured", block: 23995000, time: "2026-12-14T09:22:41.000Z", tx: "0x4444444444444444444444444444444444444444444444444444444444444444", subject: "0x880ad1d79c50f9fa0050cddad139e52e06b9c725" },
        historyFrom: "2024-06-01",
        openGaps: 0,
        refreshedAt: "2026-12-17T01:16:14.106Z",
      },
      {
        chain: "base",
        token: "EURC",
        contract: "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42",
        asOfDay: "2026-12-16",
        asOfBlock: 24000222,
        asOfTime: "2026-12-16T23:59:59.000Z",
        totalSupply: 185000000,
        supplyChange: { d1: 150000, d7: 1200000, d30: 6400000 },
        netIssuance7d: { cctpV1: 1600000, cctpV2: 500000, gateway: 210000, unlabelled: -1110000 },
        completeDays7d: 7,
        mints7d: 260,
        burns7d: 205,
        paused: false,
        implementation: "0x2ce6311ddae708829bc0784c967b7d77d19fd779",
        lastUpgradeAt: "2023-12-14T18:34:07.000Z",
        roles: { masterMinter: "0x2230393edad0299b7e7b59f20aa856cd1bed52e1", blacklister: "0x1f2e3a640175d20ac31ed523b6733b977173e277", pauser: "0xd3571b3bc51cecff49194ad67afffc648d5e07b4", owner: "0x3abd6f64a422225e61e435bae41db12096106df7" },
        blacklist: { current: 2, complete: true, adds30d: 0, removes30d: 0 },
        lastControlEvent: { type: "MinterConfigured", block: 23999600, time: "2026-12-16T11:02:19.000Z", tx: "0x5555555555555555555555555555555555555555555555555555555555555555", subject: "0x880ad1d79c50f9fa0050cddad139e52e06b9c725" },
        historyFrom: "2024-06-01",
        openGaps: 0,
        refreshedAt: "2026-12-17T01:16:14.106Z",
      },
    ],
  },
  "/event-risk": {
    source: "Blockchain IQ",
    disclaimer: "Market data and analysis, not investment advice.",
    terms: "https://www.blockchainiq.co/terms",
    fixture: true,
    note: OFFLINE_FIXTURE_NOTE,
    count: 5,
    data: {
      from: "2026-12-17",
      days: 7,
      events: [
        { id: "fixture:ecb:2026-12-17", date: "2026-12-17", time: "08:15", category: "Monetary", region: "EU", title: "ECB rate decision", importance: 3, firm: true, source: "ECB", sourceUrl: "https://www.ecb.europa.eu/press/calendars/html/index.en.html" },
        { id: "fixture:boj:2026-12-18", date: "2026-12-18", time: "TBD", category: "Monetary", region: "JP", title: "Bank of Japan rate decision", importance: 3, firm: true, source: "Bank of Japan", sourceUrl: "https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm" },
        { id: "fixture:cpi:2026-12-18", date: "2026-12-18", time: "08:30", category: "Macro", region: "US", title: "Consumer Price Index (CPI)", importance: 3, firm: true, source: "FRED", sourceUrl: "https://fred.stlouisfed.org/releases/calendar" },
        { id: "fixture:treasury:2026-12-21", date: "2026-12-21", time: "11:30", category: "Treasury", region: "US", title: "13-week and 26-week bill auctions", importance: 2, firm: true, source: "US Treasury", sourceUrl: "https://www.treasurydirect.gov/auctions/announcements-data-results/" },
        { id: "fixture:mica:2026-12-22", date: "2026-12-22", time: null, category: "Regulatory", region: "EU", title: "MiCA transitional-period reporting milestone (example)", importance: 2, firm: false, source: "ESMA", sourceUrl: "https://www.esma.europa.eu/esmas-activities/digital-finance-and-innovation/markets-crypto-assets-regulation-mica" },
      ],
      highImportance: 3,
    },
  },
};

/** Client-side record of a request that reached the mock seller. */
export interface MockSellerRequest {
  /** 1-based order of arrival. */
  sequence: number;
  method: string;
  path: string;
  /** Whether the request carried a PAYMENT-SIGNATURE header (i.e. was a signed retry). */
  signed: boolean;
  /** `payload.authorization.value` decoded from a signed retry (atomic USDC), or null for an unpaid request. */
  authorizedAmount: string | null;
  status: number;
}

export interface BiqMockSeller {
  url: string;
  requests: MockSellerRequest[];
  close: () => Promise<void>;
}

export interface BiqMockSellerOptions {
  /** Override atomic USDC amounts per path, e.g. { "/event-risk": "50001" } to exercise the spend ceiling. */
  prices?: Record<string, string>;
  /** Paths for which the signed retry should fail with `failStatus` instead of returning 200 + fixture. */
  failPaths?: readonly string[];
  /** HTTP status used for `failPaths` (default 503). */
  failStatus?: number;
  /** Replace the default example payloads per path. */
  fixtures?: Record<string, unknown>;
}

function encodeHeader(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

/**
 * Start a localhost-only x402 v2 seller that serves the example fixtures.
 * First request per resource: 402 + PAYMENT-REQUIRED. Retry with a well-formed
 * PAYMENT-SIGNATURE authorizing the exact amount: 200 + PAYMENT-RESPONSE with a
 * synthetic settlement hash. It records every request (with status) for tests
 * and for the demo transcript. No request ever leaves 127.0.0.1.
 */
export async function startBiqMockSeller(options: BiqMockSellerOptions = {}): Promise<BiqMockSeller> {
  const requests: MockSellerRequest[] = [];
  const failStatus = options.failStatus ?? 503;
  let baseUrl = "";

  const server = http.createServer((req, res) => {
    const path = req.url ?? "/";
    const method = req.method ?? "GET";
    const signedHeader = typeof req.headers["payment-signature"] === "string" ? req.headers["payment-signature"] : null;
    let authorizedAmount: string | null = null;
    const record = (status: number): void => {
      requests.push({ sequence: requests.length + 1, method, path, signed: Boolean(signedHeader), authorizedAmount, status });
    };
    const sendJson = (status: number, body: unknown, headers: Record<string, string> = {}): void => {
      record(status);
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };

    const known = path in MOCK_RESOURCES;
    if (!known) {
      sendJson(404, { error: "path is not served by the offline mock seller", path, fixture: true });
      return;
    }
    const resourcePath = path as MockResourcePath;
    const amount = options.prices?.[path] ?? MOCK_RESOURCES[resourcePath].amountAtomic;

    if (!signedHeader) {
      const challenge = {
        x402Version: 2,
        error: "Payment required (offline mock seller)",
        resource: { url: `${baseUrl}${path}`, description: "offline example fixture", mimeType: "application/json" },
        accepts: [
          {
            scheme: "exact",
            network: BIQ_BASE_NETWORK,
            amount,
            asset: BASE_USDC,
            payTo: BIQ_BASE_PAY_TO,
            maxTimeoutSeconds: 300,
            extra: { name: "USD Coin", version: "2" },
          },
        ],
      };
      sendJson(
        402,
        { error: "Payment required (offline mock seller)", price: MOCK_RESOURCES[resourcePath].priceLabel, fixture: true },
        { "PAYMENT-REQUIRED": encodeHeader(challenge) },
      );
      return;
    }

    // Verify the signed retry authorizes exactly this seller, asset, network and amount.
    let wire: Record<string, any>;
    try {
      wire = JSON.parse(Buffer.from(signedHeader, "base64").toString("utf8")) as Record<string, any>;
    } catch {
      sendJson(400, { error: "PAYMENT-SIGNATURE is not base64 JSON", fixture: true });
      return;
    }
    const authorization = wire?.payload?.authorization ?? {};
    authorizedAmount = authorization.value === undefined || authorization.value === null ? null : String(authorization.value);
    const accepted = wire?.accepted ?? {};
    const matches =
      String(authorization.value ?? "") === amount &&
      String(accepted.amount ?? "") === amount &&
      String(accepted.network ?? "") === BIQ_BASE_NETWORK &&
      String(accepted.asset ?? "").toLowerCase() === BASE_USDC.toLowerCase() &&
      String(accepted.payTo ?? "").toLowerCase() === BIQ_BASE_PAY_TO.toLowerCase();
    if (!matches) {
      sendJson(400, { error: "signed authorization does not match the offline mock challenge", fixture: true });
      return;
    }

    if (options.failPaths?.includes(path)) {
      // Signed retry fails upstream: no receipt, no fixture. The client must throw.
      sendJson(failStatus, { error: "offline mock seller simulated upstream failure", path, fixture: true });
      return;
    }

    const payer = typeof authorization.from === "string" ? authorization.from : "0x0000000000000000000000000000000000000001";
    const receipt = { success: true, payer, transaction: syntheticTx(path), network: BIQ_BASE_NETWORK };
    const payload = options.fixtures?.[path] ?? OFFLINE_FIXTURES[resourcePath];
    sendJson(200, payload, { "PAYMENT-RESPONSE": encodeHeader(receipt) });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
  return {
    url: baseUrl,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
