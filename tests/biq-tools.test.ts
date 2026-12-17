import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey } from "viem/accounts";
import { createBiqTools, type BiqTools } from "../src/biq-tools.ts";
import { BIQ_BASE_NETWORK, BIQ_BASE_PAY_TO, BASE_USDC } from "../src/biq-x402.ts";
import {
  TEST_TX,
  baseRequirement,
  decodeSignedHeader,
  receiptHeader,
  requiredHeader,
  startMock,
  successReceipt,
} from "./helpers.ts";

const throwawayKey = generatePrivateKey();

const EXPECTED = {
  biqMarketBrief: { path: "/brief", price: "$0.01", amount: "10000" },
  biqStablecoinSupply: { path: "/stablecoins", price: "$0.02", amount: "20000" },
  biqEventRisk: { path: "/event-risk", price: "$0.05", amount: "50000" },
} as const;

type Executable = { execute: (input: unknown, options: { toolCallId: string; messages: unknown[] }) => Promise<any> };

function runTool(tools: BiqTools, name: keyof typeof EXPECTED) {
  const definition = tools[name] as unknown as Executable;
  assert.equal(typeof definition.execute, "function", `${name}.execute must exist`);
  return definition.execute({}, { toolCallId: `test-${name}`, messages: [] });
}

test("createBiqTools exposes exactly the three documented tools without needing a key", (t) => {
  const previous = process.env.BIQ_PRIVATE_KEY;
  delete process.env.BIQ_PRIVATE_KEY;
  t.after(() => {
    if (previous !== undefined) process.env.BIQ_PRIVATE_KEY = previous;
  });

  const tools = createBiqTools();
  assert.deepEqual(Object.keys(tools), ["biqMarketBrief", "biqStablecoinSupply", "biqEventRisk"]);
  for (const name of Object.keys(EXPECTED) as Array<keyof typeof EXPECTED>) {
    const tool = tools[name];
    assert.equal(typeof tool.description, "string", `${name} uses a fixed description`);
    const description = tool.description as string;
    assert.ok(description.length > 80, `${name} needs a description the model can choose from`);
    assert.ok(description.includes(EXPECTED[name].price), `${name} description should state the ${EXPECTED[name].price} price`);
    assert.ok(description.includes("x402"));
    assert.ok(description.includes("Base"));
    assert.ok(tool.inputSchema, `${name} needs a zod input schema`);
    assert.equal(typeof (tool as unknown as Executable).execute, "function");
  }
});

test("tool input schemas are zod objects that accept {} and reject non-objects", () => {
  const tools = createBiqTools({ privateKey: throwawayKey });
  for (const name of Object.keys(EXPECTED) as Array<keyof typeof EXPECTED>) {
    const schema = tools[name].inputSchema as unknown as { safeParse: (value: unknown) => { success: boolean; data?: unknown } };
    const empty = schema.safeParse({});
    assert.equal(empty.success, true, `${name} accepts an empty parameter object`);
    assert.deepEqual(empty.data, {});
    for (const bad of [null, "brief", 42, ["brief"]]) {
      assert.equal(schema.safeParse(bad).success, false, `${name} must reject ${JSON.stringify(bad)}`);
    }
    // No tool charges on unexpected model-supplied arguments: z.object({}) strips them.
    const extra = schema.safeParse({ days: 90, unexpected: true });
    assert.equal(extra.success, true);
    assert.deepEqual(extra.data, {});
  }
});

test("each tool pays exactly its own resource over 402 -> 200 and returns the settlement receipt", async (t) => {
  const expectedByPath = new Map<string, { amount: string; price: string; name: string; tx: string }>();
  // Deterministic synthetic receipts, derived from each tool name (test only).
  const hashFor = (name: string) => `0x${Buffer.from(`mock:${name}`, "utf8").toString("hex").padEnd(64, "0").slice(0, 64)}`;
  for (const [name, expected] of Object.entries(EXPECTED)) {
    expectedByPath.set(expected.path, { amount: expected.amount, price: expected.price, name, tx: hashFor(name) });
  }

  const mock = await startMock((req, res) => {
    const requestPath = req.url ?? "";
    const expected = expectedByPath.get(requestPath);
    assert.ok(expected, `unexpected resource path ${requestPath}`);
    const signed = req.headers["payment-signature"] as string | undefined;
    if (!signed) {
      res.writeHead(402, {
        "content-type": "application/json",
        "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ amount: expected.amount })]),
      });
      res.end(JSON.stringify({ error: "Payment required", price: expected.price }));
      return;
    }
    const wire = decodeSignedHeader(signed);
    assert.equal(wire.accepted.amount, expected.amount, `${expected.name} must pay its list price`);
    assert.equal(wire.accepted.network, BIQ_BASE_NETWORK);
    assert.equal(wire.accepted.asset.toLowerCase(), BASE_USDC.toLowerCase());
    assert.equal(wire.accepted.payTo.toLowerCase(), BIQ_BASE_PAY_TO.toLowerCase());
    assert.equal(wire.payload.authorization.value, expected.amount);
    const header = receiptHeader(successReceipt(expected.tx));
    res.writeHead(200, { "content-type": "application/json", "PAYMENT-RESPONSE": header });
    res.end(JSON.stringify({ source: "Blockchain IQ", data: { resource: req.url, price: expected.price } }));
  });
  t.after(mock.close);

  const tools = createBiqTools({ privateKey: throwawayKey, baseUrl: mock.url });
  for (const name of ["biqMarketBrief", "biqStablecoinSupply", "biqEventRisk"] as const) {
    const result = await runTool(tools, name);
    assert.equal(result.path, EXPECTED[name].path, `${name} must call ${EXPECTED[name].path}`);
    assert.equal(result.url, `${mock.url}${EXPECTED[name].path}`);
    assert.equal(result.status, 200);
    assert.equal(result.transaction, expectedByPath.get(EXPECTED[name].path)?.tx, `${name} must return the receipt's transaction hash`);
    assert.equal(result.network, BIQ_BASE_NETWORK);
    assert.deepEqual(result.data, { source: "Blockchain IQ", data: { resource: EXPECTED[name].path, price: EXPECTED[name].price } });
  }
  assert.equal(mock.requests.length, 6, "three tools, one unpaid probe + one paid retry each");
  assert.deepEqual(mock.requests.filter((r) => r.paymentSignature).map((r) => r.url), ["/brief", "/stablecoins", "/event-risk"]);
});

test("calling a tool without BIQ_PRIVATE_KEY fails clearly and never contacts the server", async (t) => {
  const previous = process.env.BIQ_PRIVATE_KEY;
  delete process.env.BIQ_PRIVATE_KEY;
  t.after(() => {
    if (previous !== undefined) process.env.BIQ_PRIVATE_KEY = previous;
  });
  const mock = await startMock((_req, res) => {
    res.writeHead(500);
    res.end("must not be reached");
  });
  t.after(mock.close);

  const tools = createBiqTools({ baseUrl: mock.url });
  for (const name of ["biqMarketBrief", "biqStablecoinSupply", "biqEventRisk"] as const) {
    await assert.rejects(() => runTool(tools, name), /BIQ_PRIVATE_KEY is missing or malformed/);
  }
  assert.equal(mock.requests.length, 0, "no unpaid probe either: the key check happens before the first request");
});

test("tools surface a server error and a spend-guard refusal instead of reporting success", async (t) => {
  const mock = await startMock((req, res, index) => {
    if (index === 0) {
      res.writeHead(402, {
        "content-type": "application/json",
        "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ amount: "50001", payTo: BIQ_BASE_PAY_TO })]),
      });
      res.end("{}");
      return;
    }
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "internal failure" }));
  });
  t.after(mock.close);

  const tools = createBiqTools({ privateKey: throwawayKey, baseUrl: mock.url });
  await assert.rejects(() => runTool(tools, "biqEventRisk"), /maxAmountPerPayment|spendControls/);
  assert.equal(mock.requests.length, 1, "the over-ceiling challenge was never paid");

  // Now a within-cap challenge followed by a 500: the tool must throw, not return fake success.
  const mock2 = await startMock((_req, res, index) => {
    if (index === 0) {
      res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": requiredHeader([baseRequirement({ amount: "10000" })]) });
      res.end("{}");
      return;
    }
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "internal failure after payment attempt" }));
  });
  t.after(mock2.close);
  const tools2 = createBiqTools({ privateKey: throwawayKey, baseUrl: mock2.url });
  await assert.rejects(() => runTool(tools2, "biqMarketBrief"), /\/brief returned HTTP 500/);
  assert.equal(mock2.requests.length, 2);
});

test("TEST_TX constant is a well-formed bytes32 (fixture sanity)", () => {
  assert.match(TEST_TX, /^0x[0-9a-f]{64}$/);
});
