# biq-x402-vercel-ai-sdk

**Live static demo (GitHub Pages):** <https://oleenwang.github.io/biq-x402-vercel-ai-sdk/demo.html> — the self-contained offline walkthrough served from `docs/demo.html`. Every figure and transaction hash on that page is labelled example data.

[![CI](https://github.com/oleenwang/biq-x402-vercel-ai-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/oleenwang/biq-x402-vercel-ai-sdk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/offline%20tests-58%20passing-2ea44f.svg)](#tests-and-ci)

Vercel AI SDK tools that let an agent buy [Blockchain IQ](https://www.blockchainiq.co/agents) crypto and macro data **per call** over **x402 v2**, paying **USDC on Base**. No account, no API key, no subscription: the wallet signs one EIP-3009 authorization for the exact challenge it was given.

Built for the **Blockchain IQ Happy Holidays Build Contest — Vercel AI SDK slot**. Real paid call already settled on Base: [`0xc46205bc…b68285`](https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285) ($0.01, HTTP 200).

> A tool can spend real USDC when you call it with a funded `BIQ_PRIVATE_KEY`. `demo`, `demo:agent` (offline mock mode, the default), `probe`, `smoke`, `test`, `typecheck` and `build` are all free and never send a real payment. Only `paid` and `demo:agent -- --live` can move USDC.

**Static walkthrough:** open [`docs/demo.html`](./docs/demo.html) in a browser for a self-contained page showing the 402 → signed retry → 200 flow, the three tools' example outputs and the offline agent transcript. Every number and transaction hash on that page is labelled **example data** (offline fixtures, synthetic hashes).

## Judges' quickstart (5 minutes)

| | |
|---|---|
| **Slot** | Vercel AI SDK |
| **Repo** | <https://github.com/oleenwang/biq-x402-vercel-ai-sdk> (public, MIT) |
| **Payout wallet (Base)** | `0x7D3142475b7f1E59908f44990267bA06aBEB7B8D` |
| **Commitment** | The repository stays public for at least 90 days after payment. |

```sh
git clone https://github.com/oleenwang/biq-x402-vercel-ai-sdk && cd biq-x402-vercel-ai-sdk
pnpm install --frozen-lockfile     # Node >= 22.18
pnpm test                          # 58 offline tests: no network, no key, no USDC
pnpm typecheck                     # tsc --noEmit
pnpm oracle:verify                 # ECDSA + ML-DSA-65 + SLH-DSA-SHA2-128f over a REAL capture -> VERIFIED
export BIQ_PRIVATE_KEY=0x...       # your own funded Base wallet (USDC only; no ETH needed)
pnpm paid                          # ONE real paid call: GET /brief, $0.01 USDC on Base
```

Expected `pnpm paid` output: `status 200`, `$0.0100` paid on `eip155:8453`, a settlement `transaction` hash and your `payer` address. No key? `pnpm demo` still fetches the live 402 challenge for free.

**Real paid calls already settled on Base mainnet**

| When | Resource | Price | Transaction |
|---|---|---|---|
| 2026-12-16 | `GET /brief` through `biqMarketBrief` (`pnpm paid`) | $0.01 | [`0xc46205bc…b68285`](https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285) |
| 2026-12-18 | `GET /oracle/price/cbBTC` — Signed Oracle | $0.03 | [`0x9700195f…793d51c`](https://basescan.org/tx/0x9700195f10f1a635f08284131c3e293a721243f312fed519ba224c707793d51c) |

### How the judging criteria map to this repo

| Criterion | Where to look |
|---|---|
| **Payment handling** (technical) | `src/biq-x402.ts`: real x402 v2 flow — 402 challenge → EIP-3009 authorization signed locally → retry with `PAYMENT-SIGNATURE` → 200 + receipt. Per-call ceiling `$0.05`, `payTo` allowlist, exact network + USDC asset pin, all enforced *before* signing (`@x402/core` spend controls + policy). Tests: `tests/biq-x402.test.ts`. Settled txs above. |
| **Error handling** (technical) | non-2xx throws with status + body excerpt; a `success=false` receipt throws; missing/malformed key throws before any request; over-cap or wrong-recipient challenges throw with nothing signed; malformed JSON becomes bounded `{ raw }`. Tests: `tests/biq-x402.test.ts`, `tests/biq-tools.test.ts`, `tests/biq-agent.test.ts`. |
| **No secrets** (technical) | Nothing key-shaped is committed. `BIQ_PRIVATE_KEY` is read from `process.env` at call time only and never logged; tests use a random unfunded key; evidence files hold public receipts only. |
| **Tests** (technical) | `pnpm test` = 58 offline `node:test` tests (localhost mock seller, throwaway key, no USDC). CI runs `install --frozen-lockfile`, `typecheck`, `test`, `smoke`, `demo:agent` on Node 22.18 and 24. |
| **Creativity** | The **Signed Oracle** (below): pay $0.03 for a *signed claim*, verify it locally — ECDSA signer recovery + ML-DSA-65 + SLH-DSA-SHA2-128f + freshness + value==priceUsd — and refuse to hand the model a number that does not verify. Plus the free daily transparency log. `src/biq-oracle.ts`, `pnpm oracle:verify`. |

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
pnpm demo:agent                   # offline AI SDK agent loop: mock model + localhost mock seller, $0
pnpm smoke                        # constructs tools + x402 client with a throwaway key, no network
pnpm test                         # 58 offline tests: localhost mock, throwaway key, no USDC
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

## Agent loop (AI SDK)

`pnpm demo:agent` runs a **real Vercel AI SDK agent tool loop**: `generateText()` from `ai@7.1.5` with the three `tool()` definitions from `createBiqTools()`. `runBiqAgent()` in `src/biq-agent.ts` is a thin wrapper around `generateText({ model, tools, stopWhen: stepCountIs(maxSteps) })`; the model chooses tools, the AI SDK parses each tool call, `execute()` buys the data over x402, the tool result is fed back to the model, and the loop repeats until the model writes a final answer (or the step limit is reached).

The question used by the demo:

> Which stablecoin on Base has the largest supply right now, and is there any risk event in the next few days I should know about?

### Default run: offline mock, $0

```sh
pnpm demo:agent          # same as: node scripts/agent-demo.ts
```

Default mode is **offline**:

- **Model:** `createScriptedBiqModel()` — AI SDK's `MockLanguageModelV3` with a deterministic *scripted policy* (not an LLM) that reads the tool results in the prompt: call `biqMarketBrief` first; if it succeeded and flags events, call `biqStablecoinSupply` and `biqEventRisk` in parallel; then write the final answer from the actual results and receipts. Tool errors arrive as AI SDK `error-text` parts and are reported instead of treated as success.
- **Seller:** `startBiqMockSeller()` — a throwaway `127.0.0.1` HTTP server speaking the x402 v2 wire protocol: first GET → `402` + `PAYMENT-REQUIRED`; retry with `PAYMENT-SIGNATURE` → `200` + `PAYMENT-RESPONSE`. It serves clearly-labelled **example fixtures** (`fixture: true`, `note` says not live data). Response shapes follow the public Blockchain IQ catalog examples; every figure and every transaction hash is synthetic.
- **Wallet:** a fresh random, **unfunded** key per run, used only to produce a real local EIP-3009 signature against the localhost seller. `BIQ_PRIVATE_KEY` is not read.
- **Guardrails:** the same `createBiqTools()` → `biqPaidGet()` path as real use, with `maxAmountPerPayment: "$0.05"`, `allowedPayTo: [BIQ_BASE_PAY_TO]` and the exact/Base/USDC policy enforced before signing.

Actual output is committed as [`evidence/agent-demo-output.txt`](./evidence/agent-demo-output.txt). Excerpt:

```text
Mode decision: MOCK — default: offline mock model + localhost mock seller (...)
AI SDK generateText loop finished in 3 step(s):

Step 1  (finishReason=tool-calls)
  tool-call   biqMarketBrief({})   list price $0.01
  tool-result biqMarketBrief: GET /brief -> HTTP 200, tx 0x3386a68f…f8b555, network eip155:8453

Step 2  (finishReason=tool-calls)
  tool-call   biqStablecoinSupply({})   list price $0.02
  tool-call   biqEventRisk({})   list price $0.05
  tool-result biqStablecoinSupply: GET /stablecoins -> HTTP 200, tx 0x596eebe4…a45694, network eip155:8453
  tool-result biqEventRisk: GET /event-risk -> HTTP 200, tx 0x3411ab8a…3813bb, network eip155:8453

Step 3  (finishReason=stop)
  model: Answer (grounded in offline example fixtures from the local mock seller - NOT live market data):
         1) Largest stablecoin supply on Base: USDC. ... USDC on Base at 4.40B total supply, ahead of EURC on Base at EUR 185.00M. ...
         2) Risk events in the next 7 days: 3 high-importance events out of 5 listed - ECB rate decision ...; Bank of Japan rate decision ...; Consumer Price Index (CPI) ...
         Simulated list-price total for succeeded mock calls: $0.08 (mock only; no USDC moved).

Localhost mock seller transcript (127.0.0.1 only):
   1. GET /brief        402  no payment header
   2. GET /brief        200  signed
   3. GET /stablecoins  402  no payment header
   4. GET /event-risk   402  no payment header
   5. GET /stablecoins  200  signed
   6. GET /event-risk   200  signed
OK: real generateText() + tool() loop completed: tool-call -> tool-result -> follow-up tool-call -> final text.
```

(Hashes above are shortened for display; the full synthetic hashes and the complete transcript are in the evidence file.) The demo self-checks the loop: 3 model turns, 3 tools executed, 6 localhost requests = 3 × (unpaid probe + signed retry), list-price total $0.08 simulated, and every synthetic receipt cited in the final text. It exits non-zero if that structure changes. CI runs this same offline command.

### Offline mock vs real paid mode

| | Offline mock (**default**) | Live (opt-in) |
|---|---|---|
| Command | `pnpm demo:agent` (or `--mock`) | `pnpm demo:agent -- --live` |
| Model | `MockLanguageModelV3` scripted policy | Real provider model via `@ai-sdk/openai` or `@ai-sdk/anthropic` |
| Data | Localhost mock seller, labelled example fixtures | Real Blockchain IQ x402 endpoints (`/brief`, `/stablecoins`, `/event-risk`) |
| Money | **$0**; no real provider, no BIQ key, no non-loopback network | Provider tokens **plus** real USDC on Base: list prices $0.01 + $0.02 + $0.05 = **$0.08** if each tool is called once; **≤ $0.05 per call**, enforced before signing |
| Status | Runs locally and in CI on every push | Requires keys; **not exercised by the automated tests/CI**, and no provider key was used to prepare this repo |

Live mode requires all three: `--live`, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, and a well-formed `BIQ_PRIVATE_KEY` for a funded Base wallet. If any is missing, the script prints why and falls back to the offline mock instead of spending. Optional: `BIQ_AGENT_PROVIDER=openai|anthropic` (default: OpenAI if both keys exist) and `BIQ_AGENT_MODEL=<model id>` (defaults: `gpt-4o-mini` / `claude-3-5-haiku-latest`). Without `--live`, exported provider keys are never read by the demo.

In live mode the same guardrails apply to every tool call: a challenge above the per-call ceiling, or one naming another scheme/network/asset/recipient, is refused before an authorization is signed; the refusal is passed back to the model as a tool error and the model is instructed to report it. The loop limit is 6 model turns. Note that this is **not a total-spend budget**: a live model could call tools repeatedly across turns, each call up to the per-call ceiling. To tighten it, pass a lower `maxAmountPerPayment` (e.g. `"$0.01"`) or expose only a subset of the tools.

### Use inside your own Vercel AI SDK agent

```ts
import { generateText, stepCountIs } from "ai";
import { openai } from "@ai-sdk/openai";
import { createBiqTools } from "./src/biq-tools.ts";

const tools = createBiqTools(); // reads process.env.BIQ_PRIVATE_KEY at call time

const { text, steps } = await generateText({
  model: openai("gpt-4o-mini"),
  stopWhen: stepCountIs(4),
  tools,
  prompt:
    "Which stablecoin on Base has the largest supply, and is there any risk event in the next few days? Use the Blockchain IQ tools when they add value and cite the price and settlement transaction.",
});

console.log(text);
for (const step of steps) for (const r of step.toolResults) console.log(r.toolName, JSON.stringify(r.output).slice(0, 400));
```

Both provider packages are pinned dependencies for the optional live demo, but the tool layer is provider-agnostic — bring whichever AI SDK provider you use. To expose only a subset, pass `{ biqMarketBrief: tools.biqMarketBrief }` to `generateText`.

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

## Signed Oracle — the data proves where it came from

The three tools above buy *data*. `createBiqOracleTool()` buys a **signed claim**: `GET /oracle/price/{symbol}` costs $0.03 USDC on Base and returns a price plus four signatures over the same 32-byte EIP-712 digest. The module `src/biq-oracle.ts` verifies all of it locally — no key, no RPC, no trust in the transport:

| Check | How it is verified |
|---|---|
| Digest binding | `digest === pq.digest`, 32 bytes |
| ECDSA secp256k1 | recover the signer from `signature` over the digest (viem `recoverAddress`) and compare with the published `ecdsa.signer` and the report's own `signer` |
| **ML-DSA-65** (FIPS 204) | `@noble/post-quantum` verify over the digest, context `"BIQ Oracle report v1"` |
| **SLH-DSA-SHA2-128f** (FIPS 205) | same digest, same context; both must verify |
| Freshness | `report.observedAt <= now < report.expiresAt` (optionally a tighter `maxAgeSeconds`) |
| Price consistency | `report.value / 10**decimals === priceUsd`; chain 8453, network `base`, verifier and symbol pinned |

The public keys and contexts come from the free `GET /oracle/keys`. `verifyBiqOracleReport()` returns a verdict with every sub-check and a `failures` list; `biqOraclePrice()` throws if anything fails, so the AI SDK reports a tool error instead of an unverified price. `verifyBiqOracleDailyLog()` recomputes the free daily log root — `SHA-256` over that UTC day's report digests, sorted and concatenated — and verifies both PQ signatures over it with context `"BIQ Oracle daily log v1"`.

```ts
import { createBiqTools } from "./src/biq-tools.ts";
import { createBiqOracleTool } from "./src/biq-oracle.ts";

const tools = { ...createBiqTools(), ...createBiqOracleTool() };
// the model may now call biqSignedOraclePrice({ symbol: "cbBTC" }) — $0.03,
// returns the price, the full verification verdict and the settlement tx.
```

Run it offline against the real 2026-12-18 capture committed in `fixtures/oracle/` (report `0xd0047a2b…6569ea`, daily log root `0x831f06b1…e5585`):

```text
$ pnpm oracle:verify
Blockchain IQ Signed Oracle — offline verification (no network, no key, no USDC)
scheme        biq-oracle-hybrid-v1
symbol/feed   cbBTC / BIQ_PRICE_BASE:cbBTC/USD
priceUsd      45173.29105
digest        0xd0047a2be6ab024fd291c01e02799f14c66db7baeffdf035c32f08014f6569ea
ECDSA signer  0x92AACe6225d11efCa7eCc47e247C588C8B4Ef681  matches published signer: true
PQ ML-DSA-65            keyId 94a794cbfd6fe84ba08968de96f142c2  verified: true
PQ SLH-DSA-SHA2-128f    keyId 9092bd7b14f0707ff3fd597a722a4850  verified: true
freshness     fresh   value/10^decimals == priceUsd: true
VERDICT       VERIFIED
daily log     2026-12-18 count=1 rootMatches=true pq=true -> VERIFIED
```

`tests/biq-oracle.test.ts` (21 offline tests) re-checks the real capture and the negative cases: tampered digest → ECDSA and both PQ checks fail; tampered `priceUsd` or `report.value` → price consistency fails; expired / future report → freshness fails; wrong signer, wrong context, unknown `keyId`, flipped signature byte, dropped algorithm, wrong chain → rejected. The fixture is a real paid response (`evidence/paid-call-output.txt` is the earlier `/brief` transcript); the report digest, feedId, metaHash and log root are deliberately public signed values, not keys.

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
pnpm test         # node --test tests/biq-x402.test.ts tests/biq-tools.test.ts tests/biq-agent.test.ts
pnpm demo:agent   # offline agent-loop demo: scripted mock model + localhost mock seller (also run in CI)
pnpm typecheck    # tsc --noEmit (TypeScript 5.9.3)
pnpm build        # alias of typecheck
```

All three test files run entirely offline with the Node built-in test runner. They do not contact Blockchain IQ, a facilitator or a model provider, and need no funded wallet. `tests/helpers.ts` starts a throwaway `127.0.0.1` HTTP server that acts as the seller: it answers the first GET with `402` + `PAYMENT-REQUIRED`, checks the retried request carries a real signed `PAYMENT-SIGNATURE`, and answers `200` + `PAYMENT-RESPONSE`. `tests/biq-agent.test.ts` uses the same idea through `startBiqMockSeller()` in `src/biq-fixtures.ts` plus AI SDK's `MockLanguageModelV3`, so the real `generateText()` loop and tool-call parsing run while the model stays deterministic.

**58 tests pass, 0 fail** (37 existing + 21 for the signed oracle). What they cover:

- **x402 client (`tests/biq-x402.test.ts`)**: full **402 → 200** flow through the real `@x402/fetch`, `@x402/evm`, `viem` and `ai`/`zod` code paths — the signed authorization's `from`, `to`, `value`, asset, network and amount match the challenge, and the returned `transaction`, `network`, `payer` and `data` are correct; spend controls and policy refusals before signing; key validation; error, receipt and transport branches.
- **tools (`tests/biq-tools.test.ts`)**: each of the three `tool()` definitions maps to its own resource and price (`/brief` 10000, `/stablecoins` 20000, `/event-risk` 50000); schemas accept `{}`, reject non-objects and strip unexpected fields; tool errors (over-cap, server 500) propagate; missing key fails before any request.
- **agent loop (`tests/biq-agent.test.ts`, 13 tests)**:
  - **first turn / tool-call parsing**: the scripted model is offered all three tools; AI SDK parses the `biqMarketBrief` tool-call part, executes it over the real x402 signing wire (unpaid 402 → signed retry for exactly 10000 atomic → 200 + synthetic receipt) and returns a typed tool result; the follow-up prompt contains that result only.
  - **full 3-step loop**: `generateText` ends with `steps.length === 3`: `biqMarketBrief` → parallel `biqStablecoinSupply` + `biqEventRisk` → final text. Turn 2 saw the brief result; turn 3 saw all three paid-response objects (`path`, `status`, `data`, `paymentResponse`, `transaction`, `network`). The final text names USDC on Base, cites the CPI/ECB/BoJ events, cites all three synthetic receipts, labels the data as offline example fixtures and totals $0.08 simulated. The seller saw exactly 6 requests: per resource an unpaid 402 then a signed 200 authorizing its list price.
  - **spend ceiling**: with `/event-risk` priced at `50001` atomic ($0.050001), the default $0.05 cap refuses it: only the unpaid 402 probe reaches the seller (no `PAYMENT-SIGNATURE`, nothing signed); AI SDK passes a `tool-error` back to the model; the final answer says the risk calendar was **not available**, cites no receipt for it, and totals only the $0.03 that succeeded. With `maxAmountPerPayment: "$0.01"`, both the $0.02 and $0.05 tools are refused while the $0.01 brief still settles.
  - **error handling**: a 503 on the signed retry of `/event-risk` becomes a reported `tool-error` ("returned HTTP 503"), never a fake success; if the very first tool (`/brief`) fails, the scripted model stops and reports it without ever requesting `/stablecoins` or `/event-risk`; an **unknown tool name** and **malformed tool-call arguments** are both rejected by AI SDK validation before `execute()` runs — the seller sees zero requests — and the error is passed back to the model as a tool error; extra model-supplied arguments are stripped by `z.object({})`, so the call still buys only `/brief` for 10000 atomic.
  - **fixtures / safety**: example fixtures are flagged `fixture: true` with the "not live" note; synthetic receipts are deterministic bytes32 values, unique per resource, and never equal to the real settled `/brief` hash; the offline fixture rows actually imply the answer USDC > EURC on Base; every list price is ≤ $0.05.
  - **mode selection**: `selectAgentMode()` stays offline by default even with provider keys exported; `--mock` always wins; `--live` falls back to mock when either the provider key or `BIQ_PRIVATE_KEY` is missing/malformed; with both it selects OpenAI or Anthropic (and honours `BIQ_AGENT_PROVIDER` / `BIQ_AGENT_MODEL`). Both provider packages can be constructed with a fake key without making any request.
  - **mock seller sanity**: unpaid GET returns the exact Base/USDC challenge; a forged signature gets HTTP 400 and does not settle; a valid tool call afterwards still completes.

CI (`.github/workflows/ci.yml`) runs `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm smoke` and `pnpm demo:agent` (offline mock mode) on Node 22.18 and Node 24. The network-dependent `demo`/`probe` are not run in CI, and no funded key is configured there.

## Project layout

```text
src/biq-x402.ts            x402 v2 client: key check, spend ceiling + payee/asset policy, ExactEvmScheme signing, paid GET, receipt decoding
src/biq-tools.ts           Vercel AI SDK tool() definitions (createBiqTools)
src/biq-agent.ts           runBiqAgent(): generateText + stepCountIs loop; scripted MockLanguageModelV3 policy; mode selection; lazy live provider models
src/biq-fixtures.ts        labelled offline example fixtures + localhost x402 v2 mock seller (synthetic receipts, records requests)
src/biq-oracle.ts          Signed Oracle verifier: ECDSA recovery + ML-DSA-65 + SLH-DSA-SHA2-128f + daily log root; createBiqOracleTool()
fixtures/oracle/           real captured oracle report, /oracle/keys and daily log (public signed values)
scripts/verify-oracle.ts   pnpm oracle:verify: offline verification of the real capture
scripts/agent-demo.ts      pnpm demo:agent: offline by default; opt-in --live uses a real provider and real x402 payments
scripts/demo-402.ts        free live demo: 3 unpaid 402 probes, checks Base rails and prices
scripts/probe-402.ts       free /brief-only 402 probe
scripts/smoke-tools.ts     no-network construction check of tools + x402 client with a throwaway key
scripts/paid-call.ts       one real paid call through a tool (costs $0.01-$0.05)
docs/demo.html             self-contained static walkthrough (example data only): wire flow, tool outputs, agent transcript, guardrails
tests/                     offline node:test suite + localhost mock sellers (37 tests)
evidence/                  captured unpaid probe / demo / smoke / offline agent-demo outputs and the earlier real paid-call transcript
tsconfig.json              strict TypeScript config (noEmit, erasable syntax for Node type stripping)
.github/workflows/ci.yml   frozen install, typecheck, 37 tests, smoke, offline agent demo on Node 22.18 / 24
```

## Limitations and caveats

- **Read-only GETs, empty inputs.** All three tools are parameter-free (`z.object({})`). They do not pass query parameters (for example a longer event-risk window), cache results, deduplicate calls or stream partial output.
- **Base only.** Only `eip155:8453` USDC is registered, even though the seller also lists Solana and Polygon rails.
- **The ceiling is a ceiling, not a price lock.** The client signs the exact live `amount`; with the default `$0.05` cap it would also accept a $0.03 or $0.05 `/brief` challenge if you call it after the seller raises its price. Lower `maxAmountPerPayment` per use if you want a tighter limit for the cheaper tools. A refusal throws instead of falling back to another rail or an unpaid call.
- **Receipts come from the response header.** `transaction` and `network` are decoded from the facilitator's `PAYMENT-RESPONSE`; a `200` without a usable receipt returns `transaction: null` and does not claim settlement. The tool does not independently query Base to confirm finality or the transfer amount.
- **No retry after a signed request.** The wrapper sends one signed retry; if that response is non-2xx or reports `success=false`, the tool throws so the caller can inspect the receipt. There is no automatic re-sign/rebuy, cancellation or refund flow. A failed call may need on-chain reconciliation.
- **Seller availability and data quality are outside this client.** Timeouts/transport errors propagate as errors; data is provided "as is" by Blockchain IQ and is not investment advice. Review the seller's terms before relying on it.
- **Tests are offline by design.** The mock proves the client's request shape, signing path, guards and error handling; it does not prove the live seller's current availability or prices. `pnpm demo` and the paid call are the live checks.
- **Real settled paid calls so far:** one $0.01 `biqMarketBrief` call (`/brief`, tx `0xc46205bc…b68285`) and one $0.03 `/oracle/price/cbBTC` call (tx `0x9700195f…793d51c`). `/stablecoins` ($0.02) and `/event-risk` ($0.05) are covered by offline mock tests and live 402 price checks, but have **not** been settled with real USDC by this repo. No claim of real paid coverage for those two endpoints is made.
- **The offline agent demo is a scripted mock, not an LLM.** `createScriptedBiqModel()` follows a fixed policy over tool results; it proves the AI SDK tool loop, parsing, error propagation and receipt flow work end-to-end, not model reasoning quality. The example fixtures are invented for the demo and labelled as such; they are not live market data, and their transaction hashes are synthetic (not on Base, not on Basescan).
- **Live agent mode is opt-in and was not run in preparing this repo.** No `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` was used and no new USDC was spent. The provider wiring is type-checked and construction-tested with a fake key only; default model ids may need `BIQ_AGENT_MODEL` if a provider retires them. Live mode costs provider tokens plus up to the per-call ceiling on each tool call; the agent loop has no aggregate USD budget beyond the 6-turn limit and per-call $0.05 cap.
- **Static demo page only.** `docs/demo.html` is a self-contained document for local viewing (GitHub shows its source unless pages are enabled); no hosted demo, video or analytics is included.

## License

MIT — see [LICENSE](./LICENSE).
