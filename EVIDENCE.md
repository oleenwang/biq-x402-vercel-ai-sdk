# Evidence — biq-x402-vercel-ai-sdk

This file collects the verifiable evidence for this repository: the real paid
call that settled on Base, the other captures already committed under
`evidence/`, and the offline verification added for the grounded brief verdict.

Scope of the 2026-12-19 verification pass: everything below was checked
**offline** on the repository's committed evidence/fixtures. No new USDC was
spent, no funded key was used, no provider model was called, and no new paid
transaction was created. The real transaction hashes below are from the
pre-existing captures, not from this pass.

## 1. Real settled paid call — `/brief`, $0.01 USDC on Base

| Field | Value |
|---|---|
| Resource | `GET https://www.blockchainiq.co/api/x402/v1/brief` through the `biqMarketBrief` tool |
| Date | 2026-12-16 |
| HTTP status | `200` |
| Network | Base mainnet, `eip155:8453` |
| Asset / amount | native USDC on Base, `10000` atomic = **$0.01** |
| Payer | `0x7D3142475b7f1E59908f44990267bA06aBEB7B8D` |
| Settlement receipt | `success=true`, `transaction` = `0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285` |
| Transaction | `0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285` |
| Explorer | <https://basescan.org/tx/0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285> |
| Captured response | `evidence/paid-call-output.txt` (lines 1–96) |

`evidence/paid-call-output.txt` is the stdout of that call. It records
`path: "/brief"`, `status: 200`, `network: "eip155:8453"`, the payer, the
base64 `PAYMENT-RESPONSE` receipt, and the full returned brief data
(`asOf: "2026-12-16T15:41:01.953Z"`, four coin rows, four events, one flag).
The same transaction hash is cited in `README.md` and in
`tests/biq-agent.test.ts` (`REAL_PAID_TX`). The earlier README also records
Base block `71226437` and receipt `status=1` for this transaction; this pass
did not re-query the chain or Basescan.

## 2. Second real settled paid call — `/oracle/price/cbBTC`, $0.03 USDC on Base

The repository README records one more real paid call, made on 2026-12-18:

| Field | Value |
|---|---|
| Resource | `GET /oracle/price/cbBTC` (Signed Oracle) |
| Price | **$0.03** USDC on Base |
| Transaction | `0x9700195f10f1a635f08284131c3e293a721243f312fed519ba224c707793d51c` |
| Explorer | <https://basescan.org/tx/0x9700195f10f1a635f08284131c3e293a721243f312fed519ba224c707793d51c> |
| Capture | `fixtures/oracle/price-cbbtc.json`, `fixtures/oracle/keys.json`, `fixtures/oracle/log-2026-12-18.json` |
| Offline verification output | `evidence/signed-oracle-verification-output.txt` |

`pnpm oracle:verify` re-verifies that real capture offline (ECDSA signer
recovery + ML-DSA-65 + SLH-DSA-SHA2-128f + freshness + value/price
consistency + daily log root). It printed `VERDICT VERIFIED` and
`daily log 2026-12-18 count=1 rootMatches=true pq=true -> VERIFIED` (exit 0).
The fixture files hold public signed values, not keys.

## 3. Existing evidence files

| File | What it is | Real money / network? |
|---|---|---|
| `evidence/paid-call-output.txt` | Captured response of the real $0.01 `/brief` call (tx `0xc46205bc…b68285`) | **Yes** — already settled on Base mainnet on 2026-12-16 |
| `evidence/demo-402-output.txt` | Live unpaid 402 probe of all three resources; recorded Base prices $0.01 / $0.02 / $0.05 and the seller's 3 advertised rails | Live network, **unpaid** (no key, no signature, no USDC) |
| `evidence/probe-402-output.txt` | Smaller live unpaid 402 probe of `/brief` | Live network, **unpaid** |
| `evidence/smoke-tools-output.txt` | Construction smoke check of the three tools + x402 client with a throwaway key | Offline, no USDC |
| `evidence/agent-demo-output.txt` | Transcript of `pnpm demo:agent` (scripted mock model + localhost mock seller) | Offline, no USDC; example fixtures, synthetic transaction hashes |
| `evidence/signed-oracle-verification-output.txt` | Output of `pnpm oracle:verify` over the real 2026-12-18 oracle capture | Offline, no USDC |
| `evidence/verdict-demo-output.txt` | **New:** output of `pnpm verdict` over `OFFLINE_FIXTURES["/brief"]` | Offline, no USDC; example fixture data, not live |
| `evidence/verdict-real-brief-output.txt` | **New:** output of `pnpm verdict -- --input evidence/paid-call-output.txt`, re-reading the real captured `/brief` payload offline | Offline, no USDC, **no new payment** |

Transaction hashes in `src/biq-fixtures.ts` and in the offline agent demo are
SHA-256-derived synthetic mock receipts (deterministic per path). They are not
on-chain transactions and must not be presented as such. The two real paid
calls recorded in this repository are `0xc46205bc…b68285` ($0.01 `/brief`)
and `0x9700195f…793d51c` ($0.03 `/oracle/price/cbBTC`).

## 4. Grounded brief verdict — offline evidence

`src/biq-verdict.ts` turns the brief payload into a deterministic
`DEFENSIVE` / `NEUTRAL` / `RISK-ON` label and a grounded conclusion. Every
claim in the conclusion is tied to a path in the payload and checked before it
is printed; `groundedBriefVerdict()` throws `BiqVerdictGroundingError` if the
check fails. See `README.md` for the scoring and grounding rules.

### 4.1 Offline re-read of the real captured paid brief

`pnpm verdict -- --input evidence/paid-call-output.txt` reads the recorded
tool response from `evidence/paid-call-output.txt` (the already-settled
transaction above) and prints:

- **mode:** `OFFLINE CAPTURED INPUT` — recorded payload re-read offline; no
  new network request or payment
- **recorded tx:** `0xc46205bc74c5de0ff5d80df63ad3bd07621b69484e7bcf0a566d260502b68285`
  (shown as recorded in the capture; the demo does not re-verify it on-chain)
- **verdict:** `DEFENSIVE` (computed score `-94.91`, confidence `1`)
- **components:** momentum `-92.17`, riskPenalty `100` (capped), stability `0`
- **asOf:** `2026-12-16T15:41:01.953Z`
- **grounding:** `OK` — 8 evidence items (30d and 7d change per coin) and
  5 risk items (1 flag + 4 events of importance 2 or 3) resolved in the
  recorded `/brief` payload
- **tamper control:** a copy with a fabricated `change30d=999.99` was rejected
  by the grounding check

Full transcript: `evidence/verdict-real-brief-output.txt`. This is a
deterministic re-evaluation of already-paid data, not a new paid call.

### 4.2 Repository fixture demo

`pnpm verdict` (no arguments) reads `OFFLINE_FIXTURES["/brief"]` from
`src/biq-fixtures.ts` — clearly-labelled example data, not live market data —
and prints:

- **verdict:** `DEFENSIVE` (computed score `-38.44`, confidence `1`)
- **components:** momentum `-5.29`, riskPenalty `100` (capped), stability `0`
- **grounding:** `OK` — 8 evidence items and 4 risk items (1 flag + 3
  importance-3 events)
- **tamper control:** fabricated `change30d=999.99` rejected

Full transcript: `evidence/verdict-demo-output.txt`. No network, no wallet
key, no USDC.

### 4.3 Grounding and test evidence

`tests/biq-verdict.test.ts` (12 offline tests) covers:

- exact fixture and real-capture verdicts (scores, components, confidence,
  evidence/risk counts, `dataGaps` empty);
- independent re-resolution of every cited path, verbatim check of every quote,
  and the event `importanceField` check;
- rejection of: a tampered claimed value, an invented number in a sentence, a
  different real payload number substituted into another field's sentence, a
  non-verbatim quote, a moved event importance, a rewritten conclusion, an
  unpaid/unknown source, a missing payload field, a changed flag, and a
  missing `asOf`;
- unusable payloads (`null`, strings, arrays, missing `data`) refused with
  `BiqVerdictError`; an empty brief returns `NEUTRAL` with recorded data gaps
  and no citations; malformed rows are gap-listed, never coerced;
- scoring rules (30d/7d momentum, importance-2/3 and flag penalties,
  importance-1 ignored, 100-point penalty cap, thresholds, no-momentum
  neutrality);
- the CLI: fixture exit 0, real-capture `--input` exit 0, invalid input exit 1
  with no stdout, bad argument exit 2, `--help` exit 0, with
  `BIQ_PRIVATE_KEY` / provider keys removed from the environment.

## 5. Verification runs (2026-12-19, local offline)

Environment: Windows, Node `v24.22.3`, pnpm `11.28.5`, repository checkout with
`pnpm install --frozen-lockfile` completed from the committed lockfile
(`@noble/post-quantum 0.8.0` installed).

| Command | Result |
|---|---|
| `pnpm test` | **70 tests, 70 pass, 0 fail** (58 pre-existing + 12 new verdict tests), ~20–35 s |
| `pnpm typecheck` | exit 0 (`tsc --noEmit`) |
| `pnpm verdict` | exit 0; fixture verdict `DEFENSIVE`, grounding `OK`; transcript in `evidence/verdict-demo-output.txt` |
| `pnpm verdict -- --input evidence/paid-call-output.txt` | exit 0; real captured brief re-read offline, verdict `DEFENSIVE`, grounding `OK`; transcript in `evidence/verdict-real-brief-output.txt` |
| `pnpm oracle:verify` | exit 0; `VERDICT VERIFIED` for the real oracle capture |
| `pnpm demo:agent` | exit 0; offline AI SDK loop, 3 steps, $0.08 simulated, no USDC |
| `pnpm smoke` | exit 0; tools + x402 client construct with throwaway key, no network |

Tail of the `pnpm test` summary observed:

```text
ℹ tests 70
ℹ suites 0
ℹ pass 70
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

## 6. What was not done in this pass

- No real x402 payment was made; no new on-chain transaction exists from this
  pass. `/stablecoins` ($0.02) and `/event-risk` ($0.05) remain covered by
  offline mock tests and live unpaid 402 price probes only; no claim of real
  paid coverage for those two endpoints is made.
- No private key, API key or token was printed, committed, or read by the
  new `pnpm verdict` demo/tests (the tests remove wallet/provider key
  variables from the demo environment).
- The verdict is a deterministic heuristic over one $0.01 brief payload; it
  is not investment advice, not a price oracle, and not an LLM claim of
  certainty.

## 7. Reproduce

```sh
git clone https://github.com/oleenwang/biq-x402-vercel-ai-sdk.git
cd biq-x402-vercel-ai-sdk
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm verdict
pnpm verdict -- --input evidence/paid-call-output.txt
pnpm oracle:verify
pnpm demo:agent
pnpm smoke
```

Everything in that block is offline and free. Only `pnpm paid` and
`pnpm demo:agent -- --live` can spend real USDC, and neither is run by CI or
by the tests.

## 8. Money accounting

| Item | Amount |
|---|---|
| Money **we** spent building this entry | **$0.00** |
| Contest-entry payments made once, by the team wallet | **$0.04** in total: `$0.01` for `/brief` (tx `0xc46205bc…b68285`) and `$0.03` for `/oracle/price/cbBTC` (tx `0x9700195f…3d51c`) |
| Income this repository has generated | **$0.00** |
| Cost of one live `pnpm paid` run for a judge | $0.01 (USDC on Base) |
| Cost of `pnpm verdict`, `pnpm test`, `pnpm demo:agent`, `pnpm oracle:verify` | $0.00 (offline) |

Every command listed in section 7 is free: it either runs entirely offline or
reads recorded captures. Only `pnpm paid` and `pnpm demo:agent -- --live`
can move USDC, and neither was run while preparing this evidence. No transfer,
no KYC, no subscription and no charge of any kind was made beyond the two
contest-entry payments above.
