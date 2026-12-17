# biq-x402-vercel-ai-sdk

Vercel AI SDK tools that let an agent buy [Blockchain IQ](https://www.blockchainiq.co/agents) crypto and macro data **per call** over **x402 v2**, paying **USDC on Base**. No account, no API key, no subscription: the wallet signs one EIP-3009 authorization for the exact challenge it was given.

Built for the **Blockchain IQ Happy Holidays Build Contest — Vercel AI SDK slot**. Real paid call already settled on Base: [`0xc46205bc…b68285`](https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285) ($0.01, HTTP 200).

> A tool can spend real USDC when you call it with a funded `BIQ_PRIVATE_KEY`. `demo`, `probe`, `smoke`, `test`, `typecheck` and `build` are all free and never sign or send a payment.

## The problem it solves

An AI agent that needs a fresh market brief, stablecoin supply snapshot or event-risk calendar usually hits one of three walls: a subscription key that a model can leak, a free API that is stale or rate-limited, or a human in the loop. x402 turns the purchase into part of the HTTP exchange. These tools wrap that exchange in three ordinary Vercel AI SDK `tool()` definitions so the model can choose to buy a specific piece of data, while the client code — not the model — enforces which network, asset, recipient and price are acceptable.

- **Seller API:** `https://www.blockchainiq.co/api/x402/v1`
- **Rail:** Base mainnet (`eip155:8453`), USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, seller `payTo` `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`
- **Protocol:** x402 v2: `402` + `PAYMENT-REQUIRED` header (base64 JSON) -> sign EIP-3009 `transferWithAuthorization` -> retry with `PAYMENT-SIGNATURE` -> `200` + `PAYMENT-RESPONSE` receipt
- **Payer needs:** USDC on Base only. No ETH/gas: the facilitator submits settlement.

## Architecture

```text
+--------------------------- Vercel AI SDK agent ---------------------------+
| generateText / streamText / ToolLoopAgent                                 |
|   biqMarketBrief      biqStablecoinSupply      biqEventRisk              |
|   (zod input: {})     (zod input: {})          (zod input: {})            |
+-------------------------------+-------------------------------------------+
                                | execute()
                                v
                     biqPaidGet(path, options)
                                |
            (1) ordinary GET   |  no key, no payment header
                                v
        BIQ x402 v2 endpoint  -- 402 Payment Required -->  PAYMENT-REQUIRED
                                                           (base64 JSON, 3 rails)
                                |
                                v
             x402Client (local, @x402/core 2.34.0) decides before signing
             +--------------------------------------------------------+
             | spend control : USD value of one payment <= $0.05       |
             | policy        : scheme=exact, network=eip155:8453,      |
             |                 asset=USDC on Base, payTo allowlisted   |
             | ExactEvmScheme: sign EIP-3009 authorization locally     |
             | refused?      -> throw; nothing is signed or retried    |
             +-----------------------------+--------------------------+
                                |
            (2) retry with      |  PAYMENT-SIGNATURE (signed authorization)
                                v
        BIQ endpoint + facilitator verify and settle USDC on Base
                                |
                                v
             200 OK + resource JSON + PAYMENT-RESPONSE (tx hash)
                                |
                                v
   { path, url, status, data, paymentResponse, transaction, network, payer }
```

## The three tools

`createBiqTools()` returns three standard AI SDK `tool()` definitions (zod input schemas, model-facing descriptions, and `execute` that pays + fetches + returns the data **and** the settlement receipt).

| Tool | Resource | Price/call | What the agent gets |
|---|---|---|---|
| `biqMarketBrief` | `GET /brief` | **$0.01** | BTC/ETH/SOL/XRP price, 24h/7d/30d moves, rank; macro + crypto events next 48h; risk flags. Refreshed every minute. |
| `biqStablecoinSupply` | `GET /stablecoins` | **$0.02** | Circle USDC/EURC supply, 1/7/30d change, net issuance split, mint/burn counts, paused flag, implementation, roles, blacklist count, last control event. |
| `biqEventRisk` | `GET /event-risk` | **$0.05** | US data releases, central bank decisions, Treasury auctions, dated crypto/regulatory milestones, each with official source. |

Prices above were checked against the live Base rails on **2026-12-17** (see `evidence/demo-402-output.txt`). They are seller-set and can change; the client reads the live challenge and refuses anything above its per-call ceiling rather than paying an unexpected price.

Every tool resolves to:

```ts
{
  path, url, status,
  data,                 // parsed Blockchain IQ JSON
  paymentResponse,      // raw PAYMENT-RESPONSE header (x402 settlement receipt)
  transaction,          // settlement tx hash, when the receipt carries one
  network, payer
}
```

## Quick start (free)

Requires **Node.js >= 22.18** (developed on Node 24.22.3; TypeScript runs directly via native type stripping, so there is no build artifact to compile). Use pnpm (lockfile included) or npm.

```sh
pnpm install --frozen-lockfile    # or: npm install
pnpm demo                         # live 402 probe of all 3 resources: no key, spends nothing
pnpm smoke                        # constructs tools + x402 client with a throwaway key, no network
pnpm test                         # 24 offline tests: localhost mock, throwaway key, no USDC
pnpm typecheck                    # tsc --noEmit over src/, scripts/ and tests/
```

`pnpm build` is an alias for the same `tsc --noEmit` check: this package is consumed as TypeScript source, not a compiled bundle.

### Free demo: live 402 challenges

`pnpm demo` (`scripts/demo-402.ts`) sends one ordinary GET to each resource with no key and no `PAYMENT-SIGNATURE`, decodes the challenge, and asserts the expected Base USDC terms. No USDC moves. Actual output (`evidence/demo-402-output.txt`):

```text
Free x402 demo — Blockchain IQ (unpaid GETs only; no wallet, no key, no USDC)
Base URL: https://www.blockchainiq.co/api/x402/v1

GET https://www.blockchainiq.co/api/x402/v1/brief
  HTTP 402 Payment Required
  tool           biqMarketBrief
  x402Version    2
  accepts        3 rail(s): eip155:8453, solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp, eip155:137
  Base rail      exact | eip155:8453 | amount=10000 atomic ($0.01)
                 asset=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
                 payTo=0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e
  OK: biqMarketBrief would cost $0.01 on Base via x402 v2. No payment was made.
...
Summary: 3/3 resources returned live HTTP 402 x402 v2 challenges with the expected Base USDC prices.
Every request above was a single unpaid GET: no BIQ_PRIVATE_KEY was read, no PAYMENT-SIGNATURE was sent, no USDC moved.
```

`pnpm probe` is a smaller check of `/brief` only; it fails loudly if the $0.01 Base terms change.

## Making one real paid call

Use a dedicated wallet holding only a little USDC on Base. Export its private key in your shell only (never commit it, never paste it into an issue):

```sh
export BIQ_PRIVATE_KEY=0x...        # PowerShell: $env:BIQ_PRIVATE_KEY="0x..."
pnpm paid                           # biqMarketBrief -> GET /brief, $0.01
node scripts/paid-call.ts biqStablecoinSupply   # $0.02
node scripts/paid-call.ts biqEventRisk         # $0.05
```

The payer signs the seller's exact 402 terms (`amount`, `asset`, `payTo`, `network`, EIP-712 domain). If the key is missing or malformed, the call throws before any request. If the response is non-2xx, the tool throws with the status and a body excerpt instead of pretending success.

## Use inside a Vercel AI SDK agent

```ts
import { generateText, stepCountIs } from "ai";
import { openai } from "@ai-sdk/openai";
import { createBiqTools } from "./src/biq-tools.ts";

const tools = createBiqTools(); // reads process.env.BIQ_PRIVATE_KEY at call time

const { text, steps } = await generateText({
  model: openai("gpt-4.1-mini"),
  stopWhen: stepCountIs(4),
  tools,
  prompt:
    "You are a crypto portfolio analyst. Buy the cheapest fresh market brief from Blockchain IQ, then decide whether to buy the stablecoin supply snapshot. Cite the price and the settlement transaction.",
});

console.log(text);
for (const step of steps) for (const r of step.toolResults) console.log(r.toolName, JSON.stringify(r.output).slice(0, 400));
```

`@ai-sdk/openai` is intentionally not a dependency: bring whichever AI SDK provider you use. The tool layer is provider-agnostic. To expose only a subset, pass `{ biqMarketBrief: tools.biqMarketBrief }` to `generateText`.

### Options and spending guardrails

`createBiqPaidFetch(options)` / `createBiqTools(options)` accept `BiqPaidFetchOptions`:

| Option | Default | Effect |
|---|---|---|
| `privateKey` | `process.env.BIQ_PRIVATE_KEY` at call time | 0x-prefixed 32-byte key. Missing/malformed throws before the first request. |
| `maxAmountPerPayment` | `"$0.05"` (`BIQ_DEFAULT_MAX_USD_PER_CALL`) | Per-call USD ceiling enforced by `@x402/core` spend controls before a payload is signed. A challenge above it throws with no signed retry. Covers all three current list prices; raise explicitly only if you trust the higher price. |
| `allowedPayTo` | `[BIQ_BASE_PAY_TO]` | Case-insensitive allowlist of Base recipients. Any other `payTo` is refused before signing. |
| `baseUrl` | `https://www.blockchainiq.co/api/x402/v1` | Resource root; tests point this at a localhost mock. |
| `fetchImpl` | `globalThis.fetch` | Custom fetch transport; tests use the default. |

Fixed in code: scheme `exact`, network `eip155:8453`, asset USDC on Base. The seller also advertises Solana and Polygon rails; this client only registers Base, so it cannot pay on another chain, and a challenge offering only other rails fails before signing.

The guard checks live in `@x402/core`'s client (`setSpendControls` + `registerPolicy`) and are exercised by `tests/biq-x402.test.ts`. A refusal happens **before** `ExactEvmScheme` creates a signature; the mock server sees only the unpaid request.

## Response samples

### 402 challenge (live, unpaid)

Observed 2026-12-17 with a plain GET (also in `evidence/probe-402-output.txt` and `evidence/demo-402-output.txt`):

```http
HTTP 402 Payment Required
content-type: application/json

{"error":"Payment required. Pay the PAYMENT-REQUIRED header with an x402 client and retry.","catalog":"https://www.blockchainiq.co/api/x402/v1","price":"$0.01"}
```

`PAYMENT-REQUIRED` (base64 JSON, decoded):

```json
{
  "x402Version": 2,
  "resource": { "url": "https://www.blockchainiq.co/api/x402/v1/brief", "mimeType": "application/json" },
  "accepts": [
    {
      "scheme": "exact",
      "network": "eip155:8453",
      "amount": "10000",
      "asset": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      "payTo": "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e",
      "maxTimeoutSeconds": 300,
      "extra": { "name": "USD Coin", "version": "2" }
    },
    { "scheme": "exact", "network": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", "amount": "10000", "..." : "..." },
    { "scheme": "exact", "network": "eip155:137", "amount": "10000", "..." : "..." }
  ]
}
```

`10000` atomic USDC (6 decimals) = **$0.01**. `/stablecoins` asks `20000` ($0.02) and `/event-risk` asks `50000` ($0.05) on the same Base rail. Only the Base rail is shown in full; the other two rails are abbreviated.

### 200 after payment (real settled capture, 2026-12-16)

Excerpt of `evidence/paid-call-output.txt` (captured 2026-12-16; abbreviated with `...`):

```json
{
  "path": "/brief",
  "url": "https://www.blockchainiq.co/api/x402/v1/brief",
  "status": 200,
  "data": {
    "source": "Blockchain IQ",
    "disclaimer": "Market data and analysis, not investment advice.",
    "data": {
      "asOf": "2026-12-16T15:41:01.953Z",
      "coins": [{ "symbol": "btc", "price": 42873.524999999994, "change24h": -4.945298155564959, "marketCapRank": 1 }],
      "events": [{ "date": "2026-12-17", "title": "ECB rate decision", "category": "Monetary", "importance": 3 }],
      "flags": ["2 high-importance events in the next 48h: ECB rate decision (2026-12-17); Bank of Japan rate decision (2026-12-18)"]
    }
  },
  "paymentResponse": "eyJzdWNjZXNzIjp0cnVlLCJwYXllciI6…",
  "transaction": "0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285",
  "network": "eip155:8453",
  "payer": "0x7D3142475b7f1E59908f44990267bA06aBEB7B8D"
}
```

## Verified on-chain paid call

- **What:** one `biqMarketBrief` tool call to `GET /brief`, HTTP **200**, x402 v2 settlement receipt `success=true`
- **Network / asset:** Base mainnet (`eip155:8453`), native USDC
- **Amount:** `10000` atomic = **0.01 USDC**
- **Payer:** `0x7D3142475b7f1E59908f44990267bA06aBEB7B8D` (derived from the key used at call time)
- **Transaction:** [`0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285`](https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285) — Base block 71226437, receipt `status=1`, EIP-3009 `transferWithAuthorization` from payer to seller `payTo`
- **Captured output:** [`evidence/paid-call-output.txt`](./evidence/paid-call-output.txt) — stdout of that run (public data, receipt header and tx hash only; no key material). The same transaction is linked above and visible on Basescan.

The paid call was made once on 2026-12-16. Nothing in `pnpm demo`, `pnpm smoke`, `pnpm probe`, `pnpm test`, `pnpm typecheck` or `pnpm build` signs or sends a payment; tests use a random unfunded key and a localhost server.

## Tests and CI

```sh
pnpm test         # node --test tests/biq-x402.test.ts tests/biq-tools.test.ts
pnpm typecheck    # tsc --noEmit (TypeScript 5.9.3)
pnpm build        # alias of typecheck
```

`tests/biq-x402.test.ts` and `tests/biq-tools.test.ts` run entirely offline with the Node built-in test runner. They do not contact Blockchain IQ or a facilitator and need no funded wallet. `tests/helpers.ts` starts a throwaway `127.0.0.1` HTTP server that acts as the seller: it answers the first GET with `402` + `PAYMENT-REQUIRED`, checks the retried request carries a real signed `PAYMENT-SIGNATURE`, and answers `200` + `PAYMENT-RESPONSE`.

What the 24 tests cover:

- full **402 -> 200** flow through the real `@x402/fetch`, `@x402/evm`, `viem` and `ai`/`zod` code paths: the signed authorization's `from`, `to`, `value`, asset, network and amount match the challenge, and the returned `transaction`, `network`, `payer` and `data` are correct
- each of the **three tools** maps to its own resource and price (`/brief` 10000, `/stablecoins` 20000, `/event-risk` 50000) and returns its own receipt
- **zod/tool schema**: three tools present, model-facing descriptions include their price, `inputSchema` accepts `{}`, rejects non-object inputs, and strips unexpected fields
- **spend guard**: a $0.050001 challenge is refused under the default $0.05 ceiling; a $0.05 challenge passes at the cap; a $0.02 challenge is refused under a $0.01 configured cap; mismatch `payTo` or asset and non-Base rails are refused before signing (mock sees only the unpaid request)
- **error branches**: missing/malformed key throws before any request; invalid path throws; 402 without a decodable header fails; non-2xx after the paid retry throws with status and body; `success=false` settlement receipt throws; malformed/missing receipt yields `transaction: null` rather than a guessed hash; non-JSON 200 becomes bounded `{ raw }`; nested `settlement.transaction` and `X-PAYMENT-RESPONSE` decode correctly

CI (`.github/workflows/ci.yml`) runs `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test` and `pnpm smoke` on Node 22.18 and Node 24. The network-dependent `demo`/`probe` are not run in CI.

## Project layout

```text
src/biq-x402.ts            x402 v2 client: key check, spend ceiling + payee/asset policy, ExactEvmScheme signing, paid GET, receipt decoding
src/biq-tools.ts           Vercel AI SDK tool() definitions (createBiqTools)
scripts/demo-402.ts        free live demo: 3 unpaid 402 probes, checks Base rails and prices
scripts/probe-402.ts       free /brief-only 402 probe
scripts/smoke-tools.ts     no-network construction check of tools + x402 client with a throwaway key
scripts/paid-call.ts       one real paid call through a tool (costs $0.01-$0.05)
tests/                     offline node:test suite + localhost mock seller fixtures (24 tests)
evidence/                  captured unpaid probe / demo / smoke outputs and the earlier paid-call transcript
tsconfig.json              strict TypeScript config (noEmit, erasable syntax for Node type stripping)
.github/workflows/ci.yml   frozen install, typecheck, tests, smoke on Node 22.18 / 24
```

## Limitations and caveats

- **Read-only GETs, empty inputs.** All three tools are parameter-free (`z.object({})`). They do not pass query parameters (for example a longer event-risk window), cache results, deduplicate calls or stream partial output.
- **Base only.** Only `eip155:8453` USDC is registered, even though the seller also lists Solana and Polygon rails.
- **The ceiling is a ceiling, not a price lock.** The client signs the exact live `amount`; with the default `$0.05` cap it would also accept a $0.03 or $0.05 `/brief` challenge if you call it after the seller raises its price. Lower `maxAmountPerPayment` per use if you want a tighter limit for the cheaper tools. A refusal throws instead of falling back to another rail or an unpaid call.
- **Receipts come from the response header.** `transaction` and `network` are decoded from the facilitator's `PAYMENT-RESPONSE`; a `200` without a usable receipt returns `transaction: null` and does not claim settlement. The tool does not independently query Base to confirm finality or the transfer amount.
- **No retry after a signed request.** The wrapper sends one signed retry; if that response is non-2xx or reports `success=false`, the tool throws so the caller can inspect the receipt. There is no automatic re-sign/rebuy, cancellation or refund flow. A failed call may need on-chain reconciliation.
- **Seller availability and data quality are outside this client.** Timeouts/transport errors propagate as errors; data is provided "as is" by Blockchain IQ and is not investment advice. Review the seller's terms before relying on it.
- **Tests are offline by design.** The mock proves the client's request shape, signing path, guards and error handling; it does not prove the live seller's current availability or prices. `pnpm demo` and the paid call are the live checks.

## License

MIT — see [LICENSE](./LICENSE).
