import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  BASE_USDC,
  BIQ_BASE_NETWORK,
  BIQ_BASE_PAY_TO,
  BIQ_BASE_URL,
  BIQ_DEFAULT_MAX_USD_PER_CALL,
  biqPaidGet,
  createBiqPaidFetch,
} from "../src/biq-x402.ts";
import {
  OTHER_ADDRESS,
  TEST_TX,
  baseRequirement,
  decodeSignedHeader,
  receiptHeader,
  requiredHeader,
  startMock,
  successReceipt,
} from "./helpers.ts";

// A fresh random key per test run. It is never funded and cannot move money.
const throwawayKey = generatePrivateKey();
const payer = privateKeyToAccount(throwawayKey).address;
const SAMPLE_DATA = { source: "Blockchain IQ", data: { coins: [{ symbol: "btc", price: 1 }] } };

function cleanEnv(t: { after: (fn: () => void) => void }): void {
  const previous = process.env.BIQ_PRIVATE_KEY;
  delete process.env.BIQ_PRIVATE_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.BIQ_PRIVATE_KEY;
    else process.env.BIQ_PRIVATE_KEY = previous;
  });
}

test("constants describe the Base USDC rail and the default $0.05 ceiling", () => {
  assert.equal(BIQ_BASE_NETWORK, "eip155:8453");
  assert.equal(BIQ_BASE_PAY_TO.toLowerCase(), "0x617da9383fba67e86137bc4924b8b7e400fb7c9e");
  assert.equal(BASE_USDC.toLowerCase(), "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
  assert.equal(BIQ_BASE_URL, "https://www.blockchainiq.co/api/x402/v1");
  assert.equal(BIQ_DEFAULT_MAX_USD_PER_CALL, "$0.05");
});

test("402 -> 200: signs the exact challenge, retries once with PAYMENT-SIGNATURE, returns data + receipt", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ amount: "10000" })]) });
      res.end(JSON.stringify({ error: "Payment required. Pay the PAYMENT-REQUIRED header." }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "PAYMENT-RESPONSE": receiptHeader(successReceipt(TEST_TX, { payer })) });
    res.end(JSON.stringify(SAMPLE_DATA));
  });
  t.after(mock.close);

  const result = await biqPaidGet<typeof SAMPLE_DATA>("/brief", { privateKey: throwawayKey, baseUrl: mock.url });

  assert.equal(mock.requests.length, 2, "one unpaid request + one paid retry");
  assert.equal(mock.requests[0].method, "GET");
  assert.equal(mock.requests[0].url, "/brief");
  assert.equal(mock.requests[0].paymentSignature, null, "first request must be unpaid");
  assert.match(mock.requests[1].paymentSignature ?? "", /^[A-Za-z0-9+/=]+$/);

  const signed = decodeSignedHeader(mock.requests[1].paymentSignature);
  assert.equal(signed.x402Version, 2);
  assert.equal(signed.accepted.scheme, "exact");
  assert.equal(signed.accepted.network, BIQ_BASE_NETWORK);
  assert.equal(signed.accepted.amount, "10000");
  assert.equal(signed.accepted.asset.toLowerCase(), BASE_USDC.toLowerCase());
  assert.equal(signed.accepted.payTo.toLowerCase(), BIQ_BASE_PAY_TO.toLowerCase());
  assert.equal(signed.payload.authorization.from.toLowerCase(), payer.toLowerCase());
  assert.equal(signed.payload.authorization.to.toLowerCase(), BIQ_BASE_PAY_TO.toLowerCase());
  assert.equal(signed.payload.authorization.value, "10000");
  assert.match(signed.payload.signature, /^0x[0-9a-fA-F]{130}$/, "a 65-byte EIP-712 signature is attached");

  assert.equal(result.path, "/brief");
  assert.equal(result.url, `${mock.url}/brief`);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, SAMPLE_DATA);
  assert.equal(result.transaction, TEST_TX);
  assert.equal(result.network, BIQ_BASE_NETWORK);
  assert.equal(result.payer, payer);
  assert.equal(result.paymentResponse, mock.requests.length === 2 ? receiptHeader(successReceipt(TEST_TX, { payer })) : null);
});

test("createBiqPaidFetch reads BIQ_PRIVATE_KEY lazily and reports the configured limits", (t) => {
  cleanEnv(t);
  const previous = process.env.BIQ_PRIVATE_KEY;
  try {
    process.env.BIQ_PRIVATE_KEY = throwawayKey;
    const client = createBiqPaidFetch();
    assert.equal(client.account.address, payer);
    assert.equal(client.baseUrl, BIQ_BASE_URL);
    assert.equal(client.maxAmountPerPayment, BIQ_DEFAULT_MAX_USD_PER_CALL);
    assert.deepEqual(client.allowedPayTo, [BIQ_BASE_PAY_TO.toLowerCase()]);
  } finally {
    if (previous === undefined) delete process.env.BIQ_PRIVATE_KEY;
    else process.env.BIQ_PRIVATE_KEY = previous;
  }
});

test("missing or malformed BIQ_PRIVATE_KEY throws before any request is made", async (t) => {
  cleanEnv(t);
  let calls = 0;
  const spy: typeof fetch = async () => {
    calls += 1;
    throw new Error("must not be called");
  };

  await assert.rejects(() => biqPaidGet("/brief", { fetchImpl: spy }), /BIQ_PRIVATE_KEY is missing or malformed/);
  await assert.rejects(() => biqPaidGet("/brief", { privateKey: "0x1234" as `0x${string}`, fetchImpl: spy }), /BIQ_PRIVATE_KEY is missing or malformed/);
  await assert.rejects(() => biqPaidGet("/brief", { privateKey: `0x${"zz".repeat(32)}` as `0x${string}`, fetchImpl: spy }), /BIQ_PRIVATE_KEY is missing or malformed/);
  assert.equal(calls, 0, "no request may leave the process without a valid key");
});

test("a path that is not relative to the API base is rejected before any request", async () => {
  let calls = 0;
  const spy: typeof fetch = async () => {
    calls += 1;
    throw new Error("must not be called");
  };
  await assert.rejects(() => biqPaidGet("brief", { privateKey: throwawayKey, fetchImpl: spy }), /path must start with '\/'/);
  await assert.rejects(() => biqPaidGet("https://attacker.example/brief", { privateKey: throwawayKey, fetchImpl: spy }), /path must start with '\/'/);
  assert.equal(calls, 0);
});

test("challenge above the $0.05 per-call ceiling is refused with nothing signed", async (t) => {
  // 50001 atomic USDC = $0.050001, one unit above the default ceiling.
  const mock = await startMock((_req, res) => {
    res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ amount: "50001" })]) });
    res.end("{}");
  });
  t.after(mock.close);

  await assert.rejects(() => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url }), /maxAmountPerPayment|spendControls/);
  assert.equal(mock.requests.length, 1, "the client must not retry with a signed payment");
  assert.equal(mock.requests[0].paymentSignature, null);
});

test("the ceiling is configurable: exactly $0.05 passes by default, $0.02 passes only when raised for a pricier call", async (t) => {
  const handler = (_req: unknown, res: import("node:http").ServerResponse, index: number) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ amount: "50000" })]) });
      res.end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "PAYMENT-RESPONSE": receiptHeader(successReceipt()) });
    res.end(JSON.stringify({ ok: true }));
  };

  const exactCapMock = await startMock(handler);
  t.after(exactCapMock.close);
  const ok = await biqPaidGet("/event-risk", { privateKey: throwawayKey, baseUrl: exactCapMock.url });
  assert.equal(ok.status, 200);
  assert.equal(exactCapMock.requests.length, 2);
  assert.equal(decodeSignedHeader(exactCapMock.requests[1].paymentSignature).payload.authorization.value, "50000");

  const lowCapMock = await startMock(handler);
  t.after(lowCapMock.close);
  await assert.rejects(
    () => biqPaidGet("/stablecoins", { privateKey: throwawayKey, baseUrl: lowCapMock.url, maxAmountPerPayment: "$0.01" }),
    /maxAmountPerPayment|spendControls/,
  );
  assert.equal(lowCapMock.requests.length, 1, "a $0.02 challenge must not be signed under a $0.01 ceiling");
});

test("a challenge naming a different payTo is refused before signing unless explicitly allowlisted", async (t) => {
  const challenges = [baseRequirement({ payTo: OTHER_ADDRESS })];
  const mock = await startMock((_req, res) => {
    res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader(challenges) });
    res.end("{}");
  });
  t.after(mock.close);

  await assert.rejects(() => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url }), /filtered out by policies/);
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].paymentSignature, null);

  await assert.rejects(
    () => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url, allowedPayTo: [] }),
    /allowedPayTo must contain at least one/,
  );
  await assert.rejects(
    () => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url, allowedPayTo: ["not-an-address"] }),
    /allowedPayTo contains a malformed EVM address/,
  );
});

test("a challenge with a non-USDC asset on Base is refused before signing", async (t) => {
  const mock = await startMock((_req, res) => {
    res.writeHead(402, {
      "content-type": "application/json",
      "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ asset: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2" })]),
    });
    res.end("{}");
  });
  t.after(mock.close);

  await assert.rejects(() => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url }));
  assert.equal(mock.requests.length, 1, "must not retry with a signed payment");
  assert.equal(mock.requests[0].paymentSignature, null);
});

test("a 402 that only offers another network (Solana, Polygon) is not paid", async (t) => {
  const others = [
    baseRequirement({ network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "10000", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", payTo: "HJF8qQWbgwHM3yzVSnsGDupTaZ2mfpjwwyzUfgqwvZUu" }),
    baseRequirement({ network: "eip155:137", amount: "10000", asset: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359" }),
  ];
  const mock = await startMock((_req, res) => {
    res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader(others) });
    res.end("{}");
  });
  t.after(mock.close);

  await assert.rejects(() => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url }), /No network\/scheme registered/);
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].paymentSignature, null);
});

test("a 402 without a decodable PAYMENT-REQUIRED header fails without signing", async (t) => {
  const mock = await startMock((_req, res) => {
    res.writeHead(402, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Payment required but no header" }));
  });
  t.after(mock.close);

  await assert.rejects(() => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url }), /Failed to parse payment requirements|Invalid payment required response/);
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0].paymentSignature, null);
});

test("a non-2xx answer after the paid retry throws with status and body excerpt", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader() });
      res.end("{}");
      return;
    }
    res.writeHead(503, { "content-type": "application/json", "PAYMENT-RESPONSE": receiptHeader(successReceipt()) });
    res.end(JSON.stringify({ error: "resource unavailable, not charged" }));
  });
  t.after(mock.close);

  await assert.rejects(
    () => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /\/brief returned HTTP 503/);
      assert.match(err.message, /resource unavailable, not charged/);
      return true;
    },
  );
  assert.equal(mock.requests.length, 2);
});

test("a successful 200 with a failed settlement receipt is surfaced as an error", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader() });
      res.end("{}");
      return;
    }
    res.writeHead(200, {
      "content-type": "application/json",
      "PAYMENT-RESPONSE": receiptHeader(successReceipt(TEST_TX, { success: false, errorReason: "insufficient_funds" })),
    });
    res.end(JSON.stringify(SAMPLE_DATA));
  });
  t.after(mock.close);

  await assert.rejects(() => biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url }), /settlement receipt reports success=false/);
  assert.equal(mock.requests.length, 2);
});

test("nested settlement receipts and the X-PAYMENT-RESPONSE header are decoded", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader() });
      res.end("{}");
      return;
    }
    const nested = receiptHeader({ success: true, settlement: { transaction: TEST_TX }, network: BIQ_BASE_NETWORK });
    res.writeHead(200, { "content-type": "application/json", "X-PAYMENT-RESPONSE": nested });
    res.end(JSON.stringify({ ok: true }));
  });
  t.after(mock.close);

  const result = await biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url });
  assert.equal(result.status, 200);
  assert.equal(result.transaction, TEST_TX);
  assert.equal(result.network, BIQ_BASE_NETWORK);
});

test("missing or malformed receipts do not pretend a transaction settled", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader() });
      res.end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "PAYMENT-RESPONSE": "not-json!!" });
    res.end(JSON.stringify({ ok: true }));
  });
  t.after(mock.close);

  const result = await biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url });
  assert.equal(result.status, 200);
  assert.equal(result.transaction, null);
  assert.equal(result.network, null);
  assert.equal(result.paymentResponse, "not-json!!");
});

test("a 200 with a non-JSON body is returned as bounded { raw } instead of crashing", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader() });
      res.end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "text/html", "PAYMENT-RESPONSE": receiptHeader(successReceipt()) });
    res.end("<html>gateway page</html>");
  });
  t.after(mock.close);

  const result = await biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { raw: "<html>gateway page</html>" });
  assert.equal(result.transaction, TEST_TX);
});

test("the configured allowlist accepts a second recipient only when explicitly listed", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ payTo: OTHER_ADDRESS })]) });
      res.end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "PAYMENT-RESPONSE": receiptHeader(successReceipt()) });
    res.end(JSON.stringify({ ok: true }));
  });
  t.after(mock.close);

  const result = await biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: mock.url, allowedPayTo: [OTHER_ADDRESS] });
  assert.equal(result.status, 200);
  assert.equal(mock.requests.length, 2);
  assert.equal(decodeSignedHeader(mock.requests[1].paymentSignature).payload.authorization.to.toLowerCase(), OTHER_ADDRESS.toLowerCase());
});

test("baseUrl trailing slashes are normalised and the URL is reported without a double slash", async (t) => {
  const mock = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader() });
      res.end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "PAYMENT-RESPONSE": receiptHeader(successReceipt()) });
    res.end(JSON.stringify({ ok: true }));
  });
  t.after(mock.close);

  const result = await biqPaidGet("/brief", { privateKey: throwawayKey, baseUrl: `${mock.url}///` });
  assert.equal(result.url, `${mock.url}/brief`);
  assert.equal(mock.requests[0].url, "/brief");
});
