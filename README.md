# biq-x402-vercel-ai-sdk

**Live static demo (GitHub Pages):** <https://oleenwang.github.io/biq-x402-vercel-ai-sdk/demo.html> — the self-contained offline walkthrough served from `docs/demo.html`. Every figure and transaction hash on that page is labelled example data.

[![CI](https://github.com/oleenwang/biq-x402-vercel-ai-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/oleenwang/biq-x402-vercel-ai-sdk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/offline%20tests-70%20passing-2ea44f.svg)](#tests-and-ci)

Vercel AI SDK tools that let an agent buy [Blockchain IQ](https://www.blockchainiq.co/agents) crypto and macro data **per call** over **x402 v2**, paying **USDC on Base**. No account, no API key, no subscription: the wallet signs one EIP-3009 authorization for the exact challenge it was given.

Built for the **Blockchain IQ Happy Holidays Build Contest — Vercel AI SDK slot**. Real paid call already settled on Base: [`0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285`](https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285) ($0.01, HTTP 200). Full evidence: [`EVIDENCE.md`](./EVIDENCE.md).

> A tool can spend real USDC when you call it with a funded `BIQ_PRIVATE_KEY`. `verdict`, `demo:agent` (offline mock mode, the default), `test`, `typecheck`, `build`, `oracle:verify`, `smoke` and `probe` are all free and never send a real payment. Only `paid` and `demo:agent -- --live` can move USDC. `pnpm demo` makes live **unpaid** 402 probes only.

## Judge / 30-second path

| | |
|---|---|
| **Slot** | Vercel AI SDK |
| **Repo** | <https://github.com/oleenwang/biq-x402-vercel-ai-sdk> (public, MIT) |
| **Payout wallet (Base)** | `0x7D3142475b7f1E59908f44990267bA06aBEB7B8D` |
| **Commitment** | The repository stays public for at least 90 days after payment. |
| **Evidence** | [`EVIDENCE.md`](./EVIDENCE.md) — real paid tx, captures, offline verdict re-read |

```sh
git clone https://github.com/oleenwang/biq-x402-vercel-ai-sdk.git
cd biq-x402-vercel-ai-sdk
pnpm install --frozen-lockfile     # Node >= 22.18; pnpm 11.28.5
pnpm test                          # 70 offline tests: no network, no key, no USDC
pnpm verdict                       # NEW: grounded brief verdict over the repo fixture, offline
pnpm oracle:verify                 # ECDSA + ML-DSA-65 + SLH-DSA-SHA2-128f over a REAL capture -> VERIFIED
```

No funded wallet is needed for those four commands. What you should see:

- `pnpm test`: `tests 70`, `pass 70`, `fail 0`.
- `pnpm verdict`: `verdict DEFENSIVE (computed score -38.44, confidence 1)`, `grounding OK - 8 evidence item(s) and 4 risk item(s) resolved in the paid /brief payload`, then `tamper control OK - fabricated change30d=999.99 rejected` — all over labelled **example fixture** data.
- Optional 10-second look at the real already-paid `/brief` capture, still offline:

```sh
pnpm verdict -- --input evidence/paid-call-output.txt
```

  It prints `DEFENSIVE (computed score -94.91, confidence 1)`, echoes the recorded tx `0xc46205bc…b68285`, and ends with `grounding OK - 8 evidence item(s) and 5 risk item(s) resolved in the paid /brief payload`. This re-reads a recorded payload; it makes **no** new network request and pays nothing.

Then, if you want to see the rest of the free artifacts:

```sh
pnpm demo:agent                    # real Vercel AI SDK generateText + tool() loop, offline mock model + localhost mock seller
pnpm demo                          # live unpaid 402 probe of all three resources (no key, no USDC)
pnpm typecheck                     # tsc --noEmit
```

**Only if you want to make a real paid call** (costs real USDC):

```sh
export BIQ_PRIVATE_KEY=0x...       # your own funded Base wallet (USDC only; no ETH needed)
pnpm paid                          # ONE real paid call: GET /brief, $0.01 USDC on Base
```

Expected `pnpm paid` output: `status 200`, `$0.0100` paid on `eip155:8453`, a settlement `transaction` hash and your `payer` address. PowerShell: `$env:BIQ_PRIVATE_KEY="0x..."`.

**Real paid calls already settled on Base mainnet**

| When | Resource | Price | Transaction |
|---|---|---|---|
| 2026-12-16 | `GET /brief` through `biqMarketBrief` (`pnpm paid`) | $0.01 | [`0xc46205bc…b68285`](https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285) |
| 2026-12-18 | `GET /oracle/price/cbBTC` — Signed Oracle | $0.03 | [`0x9700195f…793d51c`](https://basescan.org/tx/0x9700195f10f1a635f08284131c3e293a721243f312fed519ba224c707793d51c) |

### How the judging criteria map to this repo

| Criterion | Where to look |
|---|---|
| **Payment handling** (technical) | `src/biq-x402.ts`: real x402 v2 flow — 402 challenge → EIP-3009 authorization signed locally → retry with `PAYMENT-SIGNATURE` → 200 + receipt. Per-call ceiling `$0.05`, `payTo` allowlist, exact network + USDC asset pin, all enforced *before* signing (`@x402/core` spend controls + policy). Tests: `tests/biq-x402.test.ts`. Settled txs above. |
| **Error handling** (technical) | Non-2xx throws with status + body excerpt; a `success=false` receipt throws; missing/malformed key throws before any request; over-cap or wrong-recipient challenges throw with nothing signed; malformed JSON becomes bounded `{ raw }`; a failed verdict grounding check throws `BiqVerdictGroundingError` / exits non-zero instead of printing an ungrounded claim. Tests: `tests/biq-x402.test.ts`, `tests/biq-tools.test.ts`, `tests/biq-agent.test.ts`, `tests/biq-verdict.test.ts`. |
| **No secrets** (technical) | Nothing key-shaped is committed. `BIQ_PRIVATE_KEY` is read from `process.env` at call time only and never logged; tests use a random unfunded key; evidence files hold public receipts only. The verdict module and its demo never read a key. |
| **Tests** (technical) | `pnpm test` = **70 offline `node:test` tests** (localhost mock seller, throwaway key, no USDC). CI runs `install --frozen-lockfile`, `typecheck`, `test`, `demo:agent`, `verdict` and `smoke` on Node 22.18 and 24. |
| **Creativity** | Two evidence-first ideas: (1) **Grounded brief verdict** (below) — a deterministic verdict over the $0.01 brief where every number and quote is resolved in the paid payload or the check refuses to print it; (2) the **Signed Oracle** — pay $0.03 for a *signed claim*, verify ECDSA + ML-DSA-65 + SLH-DSA-SHA2-128f + freshness + value==priceUsd locally, and refuse to hand the model a number that does not verify. |

## Troubleshooting

| Symptom | Fix |
|---|---|
| `node` is not recognized / old version | Install **Node.js >= 22.18** (developed on Node 24.22.3). `.ts` scripts run directly via native type stripping — there is no build output to compile. Check `node --version`. |
| `pnpm` is not recognized | `corepack enable` (the repo pins `pnpm@11.28.5`) or `npm install -g pnpm@11.28.5`. `npm install` also installs dependencies, but `pnpm` is the tested path. |
| `ERR_MODULE_NOT_FOUND` or stale modules (e.g. missing `@noble/post-quantum`) | Run `pnpm install --frozen-lockfile` from the repo root. Don't copy a `node_modules` folder from another OS/machine; pnpm links are platform-specific. |
| `pnpm install --frozen-lockfile` fails with lockfile mismatch | Use the committed `pnpm-lock.yaml` unchanged with pnpm 11 (for example `packageManager` pin via corepack). If you edited `package.json`, run `pnpm install` to update the lockfile or revert the edit — don't commit a stale lockfile. |
| Tests fail binding `127.0.0.1` | The offline tests start a loopback mock seller. A sandbox/firewall that blocks localhost TCP will fail them; no outbound internet is required. |
| PowerShell argument or env issues | Set env vars as `$env:BIQ_PRIVATE_KEY="0x..."`. Pass demo flags after `--`: `pnpm verdict -- --input evidence/paid-call-output.txt`. If `pnpm.ps1` is blocked by execution policy, use `pnpm.cmd` or `corepack pnpm`. |
| `BIQ_PRIVATE_KEY is missing or malformed` | Only `pnpm paid` and the live agent need it. Format is `0x` + 64 hex characters with no spaces/quotes. `verdict`, `test`, `demo:agent`, `oracle:verify`, `smoke` and `demo` do not need it. |
| `demo:agent -- --live` stayed in mock mode | Live mode needs all three: the `--live` flag, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, and a well-formed `BIQ_PRIVATE_KEY`. The first line of output prints the exact fallback reason. Optional `BIQ_AGENT_PROVIDER=openai\|anthropic` and `BIQ_AGENT_MODEL=<id>`. |
| Challenge refused: `maxAmountPerPayment` / spend controls | The guardrail did its job: the resource asked more than the $0.05 per-call ceiling, or the challenge named another scheme/network/asset/`payTo`. Nothing was signed. Run `pnpm demo` (unpaid) to see current terms; raise the ceiling only if you intend to pay it. |
| `BiqVerdictGroundingError` or demo prints `grounding FAILED` and exits 1 | The verdict cites a field/quote that is not in the payload, or the verdict text was hand-edited. Do not publish it: re-run `pnpm verdict` (or `--input`) over a complete fresh `/brief` payload. The demo exits 1 on invalid input too. |
| `--input` says `brief payload must be an object with a data object` | The file is not a `/brief` body or a complete captured tool response (the demo accepts both: a raw brief body, or `{ path, status, data: <brief body>, transaction, … }`). Check the JSON was not truncated. |
| Real call threw after the retry (`returned HTTP ...` or `success=false`) | The wrapper does not pretend success and does not automatically re-sign/rebuy. Inspect the status/body or receipt; a failed paid call may need on-chain reconciliation. |
| Static demo page 404s / looks blank | Open [`docs/demo.html`](./docs/demo.html) directly in a browser; GitHub Pages may not be enabled for your fork. All data on the page is labelled example data. |

## What it buys

- **Seller API:** `https://www.blockchainiq.co/api/x402/v1`
- **Rail:** Base mainnet (`eip155:8453`), USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, seller `payTo` `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`
- **Protocol:** x402 v2: `402` + `PAYMENT-REQUIRED` header (base64 JSON) -> sign EIP-3009 `transferWithAuthorization` -> retry with `PAYMENT-SIGNATURE` -> `200` + `PAYMENT-RESPONSE` receipt
- **Payer needs:** USDC on Base only. No ETH/gas: the facilitator submits settlement.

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
                                |
                                v   (optional, pure & offline)
   groundedBriefVerdict(result.data) -> DEFENSIVE / NEUTRAL / RISK-ON verdict
                                        with every claim path-checked in result.data
```

## Grounded brief verdict (new)

`biqMarketBrief` buys a brief for $0.01. `src/biq-verdict.ts` turns that payload into one grounded agent conclusion, in the spirit of the `biq-asset-verdict` skill in the companion `biq-x402-skills` repo but in pure TypeScript and tailored to the single resource this package buys.

```ts
import { groundedBriefVerdict, renderBriefConclusion } from "./src/biq-verdict.ts";

// `brief` is the `/brief` body: { source, disclaimer, terms, data: { asOf, coins, events, flags } }
const verdict = groundedBriefVerdict(brief); // computes then verifies; throws if not grounded
console.log(verdict.verdict, verdict.score, verdict.confidence);
console.log(verdict.text);                    // same as renderBriefConclusion(verdict)
```

`groundedBriefVerdict()` is the safe entry point: it calls `computeBriefVerdict()` and then `assertBriefGrounding()`, which throws `BiqVerdictGroundingError` (a `BiqVerdictError`) if any claim is not grounded. Nothing in the module touches the network, x402, a wallet or `process.env`.

### Try it offline

```sh
pnpm verdict                                        # example fixture from src/biq-fixtures.ts
pnpm verdict -- --input evidence/paid-call-output.txt  # recorded real capture from 2026-12-16, offline
```

Actual fixture output: [`evidence/verdict-demo-output.txt`](./evidence/verdict-demo-output.txt). Reader's-digest version:

```text
verdict          DEFENSIVE  (computed score -38.44, confidence 1)
components       momentum -5.29  riskPenalty 100  stability 0
...
  - BTC moved 2.12% over 30d
  - BTC moved -6.21% over 7d
...
risks:
  - [35] brief.data.events[0].title: "ECB rate decision" (importance 3)
...
tamper control   OK - fabricated change30d=999.99 rejected (2 grounding problem(s))
grounding        OK - 8 evidence item(s) and 4 risk item(s) resolved in the paid /brief payload; conclusion grounded
```

Actual output over the real captured `/brief` payload (`evidence/verdict-real-brief-output.txt`): `DEFENSIVE (computed score -94.91, confidence 1)`, components `momentum -92.17 riskPenalty 100 stability 0`, **8 evidence items and 5 risk items grounded OK**. That run re-reads the existing capture offline; it is not a new paid call.

### How the verdict is computed

Everything below is deterministic and uses only the brief payload:

| Component | Rule |
|---|---|
| Coin momentum | For each coin in `data.coins`, using numeric `change30d` and/or `change7d`: `0.65 * clamp(change30d/30, -1, 1) + 0.35 * clamp(change7d/14, -1, 1)`, renormalised by the weights present and multiplied by 100. Missing both -> excluded with a data gap. |
| Momentum | Average of the coin momentum values on `[-100, 100]`. If no coin has numeric momentum, momentum is 0 and the verdict is forced to `NEUTRAL`. |
| Risk penalty | `+20` per non-empty flag string in `data.flags`; `+35` per titled event with `importance >= 3`; `+15` per titled event with `importance == 2` (importance 1 ignored). Capped at 100. A missing array or an untitled event is recorded as a data gap; untitled events are not penalised. `stability = 100 - riskPenalty`. |
| Score | `score = 0.65 * momentum - 0.35 * riskPenalty` (range `[-100, 65]`). **`>= 15` -> `RISK-ON`; `<= -15` -> `DEFENSIVE`; otherwise `NEUTRAL`** (and always `NEUTRAL` without coin momentum). |
| Confidence | Coverage, not accuracy: starts at 0.40; `+0.15` for numeric coin momentum, `+0.15` for a `data.events` array, `+0.15` for a `data.flags` array, `+0.15` when there are no data gaps; clamped to `[0, 1]`. |

The computed `score` / component numbers are explicitly derived labels; they are never part of the grounded conclusion text and are not claimed to be payload facts. The score is a ranking/label aid, not investment advice and not a price oracle.

### The grounding check

Each evidence item has the shape:

```jsonc
{
  "kind": "number",
  "source": "brief",
  "field": "data.coins[2].change30d",   // a path in the paid /brief body
  "value": 6.9,                          // the claimed value at that path
  "say": "SOL moved 6.9% over 30d"       // the sentence shown to a human
}
```

Risk items are `kind: "quote"` items pointing at `data.flags[i]` or `data.events[i].title`, with `text` equal to the quoted string, a penalty `weight`, and (for events) `importanceField: "data.events[i].importance"`.

`verifyBriefGrounding(payload, verdict)` returns a list of human-readable problems (empty list = fully grounded):

1. Every `field` must resolve in the exact payload that was bought; `value` must equal what is there (numbers within a relative tolerance of `1e-6`).
2. A `quote` item's `text` must appear **verbatim** in a string of the payload, and its `importance` (when present) must equal the value at `importanceField`.
3. A `number` item's sentence may contain only the cited value as a number (digits glued to letters, such as `30d`, are not numbers for this check). Substituting another real payload number from a different field is still rejected.
4. `verdict.asOf` must equal the payload's `data.asOf`, and `verdict.text` must be exactly the rendering of the verified evidence/risk items, so the conclusion cannot carry an unchecked sentence or number.
5. Only the paid `"brief"` source may be cited.

`assertBriefGrounding()` throws `BiqVerdictGroundingError` with the full problem list; `pnpm verdict` exits non-zero on grounding failure or unusable input, and runs a built-in tamper control (a fabricated `change30d=999.99` must be rejected) on every run. Tests cover tampered values, invented and cross-field numbers, non-verbatim quotes, moved importance, rewritten text, missing payload fields, unknown sources and missing `asOf`.

What this is **not:** it does not buy the stablecoin snapshot, event-risk calendar or oracle; it uses only the $0.01 brief. It does not call an LLM. It is not investment advice.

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

Run it offline against the real 2026-12-18 capture committed in `fixtures/oracle/` (report digest `0xd0047a2b…6569ea`, daily log root `0x831f06b1…e5585`):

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

`tests/biq-oracle.test.ts` (21 offline tests) re-checks the real capture and the negative cases: tampered digest → ECDSA and both PQ checks fail; tampered `priceUsd` or `report.value` → price consistency fails; expired / future report → freshness fails; wrong signer, wrong context, unknown `keyId`, flipped signature byte, dropped algorithm, wrong chain → rejected. The fixture is a real paid response; the report digest, feedId, metaHash and log root are deliberately public signed values, not keys.

## Quick start (free)

Requires **Node.js >= 22.18** (developed on Node 24.22.3; TypeScript runs directly via native type stripping, so there is no build artifact to compile). Use pnpm (lockfile included) or npm.

```sh
pnpm install --frozen-lockfile    # or: npm install
pnpm demo                         # live unpaid 402 probe of all 3 resources: no key, spends nothing
pnpm demo:agent                   # offline AI SDK agent loop: mock model + localhost mock seller, $0
pnpm verdict                      # offline grounded brief verdict over the repo fixture, $0
pnpm smoke                        # constructs tools + x402 client with a throwaway key, no network
pnpm test                         # 70 offline tests: localhost mock, throwaway key, no USDC
pnpm oracle:verify                # offline verification of the real signed-oracle capture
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
- **Transaction:** [`0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285`](https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285) — recorded in the existing repo evidence as Base block 71226437, receipt `status=1`, EIP-3009 `transferWithAuthorization` from payer to seller `payTo`. (Not re-queried on-chain during the 2026-12-19 offline verdict pass.)
- **Captured output:** [`evidence/paid-call-output.txt`](./evidence/paid-call-output.txt) — stdout of that run (public data, receipt header and tx hash only; no key material). The same transaction is linked above and visible on Basescan.

The paid call was made once on 2026-12-16. Nothing in `pnpm demo`, `pnpm verdict`, `pnpm smoke`, `pnpm probe`, `pnpm test`, `pnpm oracle:verify`, `pnpm typecheck` or `pnpm build` signs or sends a payment; tests use a random unfunded key and a localhost server.

## Tests and CI

```sh
pnpm test         # node --test tests/biq-x402.test.ts tests/biq-tools.test.ts tests/biq-agent.test.ts tests/biq-oracle.test.ts tests/biq-verdict.test.ts
pnpm demo:agent   # offline agent-loop demo: scripted mock model + localhost mock seller (also run in CI)
pnpm verdict      # offline grounded brief-verdict demo over the repo fixture (also run in CI)
pnpm typecheck    # tsc --noEmit (TypeScript 5.9.3)
pnpm build        # alias of typecheck
```

All five test files run entirely offline with the Node built-in test runner. They do not contact Blockchain IQ, a facilitator or a model provider, and need no funded wallet. `tests/helpers.ts` starts a throwaway `127.0.0.1` HTTP server that acts as the seller: it answers the first GET with `402` + `PAYMENT-REQUIRED`, checks the retried request carries a real signed `PAYMENT-SIGNATURE`, and answers `200` + `PAYMENT-RESPONSE`. `tests/biq-agent.test.ts` uses the same idea through `startBiqMockSeller()` in `src/biq-fixtures.ts` plus AI SDK's `MockLanguageModelV3`, so the real `generateText()` loop and tool-call parsing run while the model stays deterministic.

**70 tests pass, 0 fail** (37 client/tool/agent + 21 signed oracle + 12 verdict). What they cover:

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
- **signed oracle (`tests/biq-oracle.test.ts`, 21 tests)**: the real capture verifies; tampered digest/signature/value/symbol/feed/chain/context/keyId, expired/future reports and daily log root mismatches are rejected.
- **grounded verdict (`tests/biq-verdict.test.ts`, 12 tests)**: fixture and real-capture scores/components/confidence; every cited path resolves and each quote appears verbatim; tampered value/sentence/cross-field number/quote/importance/conclusion/source and missing payload fields are rejected; empty and malformed payloads become data gaps, not claims; scoring thresholds, penalty cap, importance filtering and no-momentum neutrality; the CLI exits 0 on fixture and `--input` real capture, 1 on unusable input, 2 on bad args, and needs no key.

CI (`.github/workflows/ci.yml`) runs `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm demo:agent`, `pnpm verdict` and `pnpm smoke` on Node 22.18 and Node 24. The network-dependent `demo`/`probe` are not run in CI, and no funded key is configured there.

## Evidence

See [`EVIDENCE.md`](./EVIDENCE.md) for the consolidated evidence index: the real settled `/brief` transaction `0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285`, the recorded oracle call, every capture in `evidence/`, the offline real-capture verdict output, and what was (and was not) run in the 2026-12-19 verification pass.

- [`evidence/paid-call-output.txt`](./evidence/paid-call-output.txt) — real $0.01 `/brief` call, HTTP 200 + settlement receipt
- [`evidence/demo-402-output.txt`](./evidence/demo-402-output.txt) — live unpaid 402 prices for all three resources
- [`evidence/probe-402-output.txt`](./evidence/probe-402-output.txt) — live unpaid `/brief` probe
- [`evidence/smoke-tools-output.txt`](./evidence/smoke-tools-output.txt) — key-free construction check
- [`evidence/agent-demo-output.txt`](./evidence/agent-demo-output.txt) — offline AI SDK tool loop (example data)
- [`evidence/signed-oracle-verification-output.txt`](./evidence/signed-oracle-verification-output.txt) — offline signed-oracle verification of the real capture
- [`evidence/verdict-demo-output.txt`](./evidence/verdict-demo-output.txt) — offline grounded verdict over the repository fixture (example data)
- [`evidence/verdict-real-brief-output.txt`](./evidence/verdict-real-brief-output.txt) — offline grounded verdict over the recorded real `/brief` capture (no new payment)

## Project layout

```text
src/biq-x402.ts              x402 v2 client: key check, spend ceiling + payee/asset policy, ExactEvmScheme signing, paid GET, receipt decoding
src/biq-tools.ts             Vercel AI SDK tool() definitions (createBiqTools)
src/biq-agent.ts             runBiqAgent(): generateText + stepCountIs loop; scripted MockLanguageModelV3 policy; mode selection; lazy live provider models
src/biq-fixtures.ts          labelled offline example fixtures + localhost x402 v2 mock seller (synthetic receipts, records requests)
src/biq-verdict.ts           grounded brief verdict: scoring, evidence/quote items, path resolver, verifyBriefGrounding/assertBriefGrounding/groundedBriefVerdict
src/biq-oracle.ts            Signed Oracle verifier: ECDSA recovery + ML-DSA-65 + SLH-DSA-SHA2-128f + daily log root; createBiqOracleTool()
fixtures/oracle/             real captured oracle report, /oracle/keys and daily log (public signed values)
scripts/verdict-demo.ts      pnpm verdict: offline brief-verdict demo (repo fixture or --input recorded capture); exits non-zero on failure
scripts/verify-oracle.ts     pnpm oracle:verify: offline verification of the real capture
scripts/agent-demo.ts        pnpm demo:agent: offline by default; opt-in --live uses a real provider and real x402 payments
scripts/demo-402.ts          free live demo: 3 unpaid 402 probes, checks Base rails and prices
scripts/probe-402.ts         free /brief-only 402 probe
scripts/smoke-tools.ts       no-network construction check of tools + x402 client with a throwaway key
scripts/paid-call.ts         one real paid call through a tool (costs $0.01-$0.05)
docs/demo.html               self-contained static walkthrough (example data only): wire flow, tool outputs, agent transcript, guardrails
tests/                       offline node:test suite (70 tests) + localhost mock sellers
evidence/                    captured probe/demo/smoke/agent-demo/verdict outputs, oracle verification, and the real paid-call transcript
EVIDENCE.md                  evidence index and verification scope
tsconfig.json                strict TypeScript config (noEmit, erasable syntax for Node type stripping)
.github/workflows/ci.yml     frozen install, typecheck, 70 tests, agent demo, verdict demo, smoke on Node 22.18 / 24
```

## Limitations and caveats

- **Read-only GETs, empty inputs.** All three tools are parameter-free (`z.object({})`). They do not pass query parameters (for example a longer event-risk window), cache results, deduplicate calls or stream partial output.
- **Base only.** Only `eip155:8453` USDC is registered, even though the seller also lists Solana and Polygon rails.
- **The ceiling is a ceiling, not a price lock.** The client signs the exact live `amount`; with the default `$0.05` cap it would also accept a $0.03 or $0.05 `/brief` challenge if you call it after the seller raises its price. Lower `maxAmountPerPayment` per use if you want a tighter limit for the cheaper tools. A refusal throws instead of falling back to another rail or an unpaid call.
- **Receipts come from the response header.** `transaction` and `network` are decoded from the facilitator's `PAYMENT-RESPONSE`; a `200` without a usable receipt returns `transaction: null` and does not claim settlement. The tool does not independently query Base to confirm finality or the transfer amount.
- **No retry after a signed request.** The wrapper sends one signed retry; if that response is non-2xx or reports `success=false`, the tool throws so the caller can inspect the receipt. There is no automatic re-sign/rebuy, cancellation or refund flow. A failed call may need on-chain reconciliation.
- **Seller availability and data quality are outside this client.** Timeouts/transport errors propagate as errors; data is provided "as is" by Blockchain IQ and is not investment advice. Review the seller's terms before relying on it.
- **Tests are offline by design.** The mock proves the client's request shape, signing path, guards and error handling; it does not prove the live seller's current availability or prices. `pnpm demo` and the paid call are the live checks.
- **Real settled paid calls so far:** one $0.01 `biqMarketBrief` call (`/brief`, tx `0xc46205bc…b68285`) and one $0.03 `/oracle/price/cbBTC` call (tx `0x9700195f…793d51c`). `/stablecoins` ($0.02) and `/event-risk` ($0.05) are covered by offline mock tests and live 402 price checks, but have **not** been settled with real USDC by this repo. The grounded verdict's offline re-read of `evidence/paid-call-output.txt` is not a new payment. No claim of real paid coverage for those two endpoints is made.
- **The offline agent demo is a scripted mock, not an LLM.** `createScriptedBiqModel()` follows a fixed policy over tool results; it proves the AI SDK tool loop, parsing, error propagation and receipt flow work end-to-end, not model reasoning quality. The example fixtures are invented for the demo and labelled as such; they are not live market data, and their transaction hashes are synthetic (not on Base, not on Basescan).
- **The grounded verdict is a deterministic heuristic over one brief.** It scores 30d/7d coin moves and scheduled risk flags/events from the $0.01 `/brief` payload only; it does not use `/stablecoins`, `/event-risk`, the oracle or market-cap data, and it is not investment advice, a forecast or a price oracle. Grounding proves a sentence matches the payload it cites, not that the seller's data is accurate or that the verdict will be right.
- **Live agent mode is opt-in and was not run in preparing this repo.** No `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` was used and no new USDC was spent. The provider wiring is type-checked and construction-tested with a fake key only; default model ids may need `BIQ_AGENT_MODEL` if a provider retires them. Live mode costs provider tokens plus up to the per-call ceiling on each tool call; the agent loop has no aggregate USD budget beyond the 6-turn limit and per-call $0.05 cap.
- **Static demo page only.** `docs/demo.html` is a self-contained document for local viewing (GitHub shows its source unless Pages are enabled); no hosted demo, video or analytics is included.

## License

MIT — see [LICENSE](./LICENSE).

## Money

| Item | Amount |
|---|---|
| Money **we** spent building this entry | **$0.00** |
| Contest-entry payments (once, team wallet) | **$0.04** — `$0.01` `/brief`, `$0.03` `/oracle/price/cbBTC` |
| Income this repository has generated | **$0.00** |

Every command in the judge path above is free and offline. Only `pnpm paid`
and `pnpm demo:agent -- --live` can spend USDC; see
[`EVIDENCE.md`](./EVIDENCE.md) section 8.
