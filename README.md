# biq-x402-vercel-ai-sdk

Vercel AI SDK tools that let an agent buy [Blockchain IQ](https://www.blockchainiq.co/agents) crypto data per call over **x402 v2**, paying native **USDC on Base**. Built for the **Blockchain IQ Happy Holidays Build Contest — Vercel AI SDK slot**.

- **Seller API:** `https://www.blockchainiq.co/api/x402/v1` (63+ resources, no account, no API key)
- **Payment rail:** `eip155:8453` (Base), USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, seller `payTo` `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e`
- **Protocol:** x402 v2 (`payment-required` header → sign EIP-3009 `transferWithAuthorization` → retry with `PAYMENT-SIGNATURE`)
- **Payer needs:** USDC on Base only. No ETH/gas: the facilitator submits settlement.

## What it gives a Vercel AI SDK agent

`createBiqTools()` returns three standard AI SDK `tool()` definitions (zod input schemas, descriptions the model can choose from, and `execute` that pays + fetches + returns the data **and** the settlement receipt):

| Tool | Resource | Price/call | What the agent gets |
|---|---|---|---|
| `biqMarketBrief` | `GET /brief` | **$0.01** | BTC/ETH/SOL/XRP price, 24h/7d/30d moves, rank; macro + crypto events next 48h; risk flags. Refreshed every minute. |
| `biqStablecoinSupply` | `GET /stablecoins` | **$0.02** | Circle USDC/EURC supply, 1/7/30d change, net issuance split, mint/burn counts, paused flag, implementation, roles, blacklist count, last control event. |
| `biqEventRisk` | `GET /event-risk` | **$0.05** | US data releases, central bank decisions, Treasury auctions, dated crypto/regulatory milestones, each with official source. |

Every tool returns:

```ts
{
  path, url, status,
  data,                 // parsed Blockchain IQ JSON
  paymentResponse,      // raw PAYMENT-RESPONSE header (x402 settlement receipt)
  transaction,          // settlement tx hash, when the receipt carries one
  network, payer
}
```

The prices are read live from the seller's 402 challenge by the x402 client; the numbers above come from the live catalog at `GET /api/x402/v1` (verified 2026-12-16).

## Install

Requires Node.js >= 22.18 (developed on Node 24.22.3; runs TypeScript directly via native type stripping). A `tsx`/`ts-node` runner works too.

```sh
pnpm install        # or: npm install
```

## Try it

### 1. Unpaid probe (no key, spends nothing)

```sh
npm run probe
```

Observed 2026-12-16 (see `evidence/probe-402-output.txt`):

```
GET https://www.blockchainiq.co/api/x402/v1/brief
HTTP 402 Payment Required
x402Version: 2
accepts: 3 rail(s)
base rail: {"scheme":"exact","network":"eip155:8453","amount":"10000","asset":"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913","payTo":"0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e","maxTimeoutSeconds":300,"extra":{"name":"USD Coin","version":"2"}}
OK: live x402 v2 $0.01 exact USDC-on-Base challenge for /brief.
```

### 2. Key-free tool smoke test (spends nothing)

```sh
node scripts/smoke-tools.ts
```

### 3. One real paid call ($0.01 USDC on Base)

Use a fresh wallet holding a small amount of USDC on Base. Export its key only in your shell (never commit it):

```sh
export BIQ_PRIVATE_KEY=0x...        # 32-byte EVM private key; PowerShell: $env:BIQ_PRIVATE_KEY="0x..."
npm run paid                        # calls biqMarketBrief -> GET /brief, prints data + tx
node scripts/paid-call.ts biqEventRisk   # optional: $0.05
```

The payer signs the seller's exact 402 terms (`amount`, `asset`, `payTo`, `network`). If Blockchain IQ returns a non-2xx, the tool throws with the status/body instead of pretending success.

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

(`@ai-sdk/openai` is intentionally not a dependency of this repo; bring whichever AI SDK provider you use. The tool layer is provider-agnostic.)

## Layout

```
src/biq-x402.ts        x402 v2 client: viem account -> ExactEvmScheme -> wrapFetchWithPayment -> typed paid GET + receipt decoding
src/biq-tools.ts       Vercel AI SDK tool() definitions (createBiqTools)
scripts/probe-402.ts   no-key liveness + challenge check
scripts/smoke-tools.ts no-network tool/client construction check
scripts/paid-call.ts   one real paid call through a tool
evidence/              captured probe output and (after funding) the paid-call receipt
```

## Design notes / limitations

- **No silent unpaid fallback:** a missing/malformed `BIQ_PRIVATE_KEY` throws before any request; non-2xx throws after the call.
- **No secrets in the repo:** the key is read from the environment; this repo ships no wallet, key file, or `.env`.
- The seller also advertises Solana and Polygon rails; this integration intentionally registers only `eip155:8453` so the buyer cannot accidentally pay on a chain the agent did not choose.
- The `transaction` field is decoded from the facilitator's base64 `PAYMENT-RESPONSE` receipt; this repo does not independently replay settlement (the chain is the source of truth).
- `probe-402.ts` asserts the current $0.01 Base challenge for `/brief`; if Blockchain IQ changes list price, the probe fails loudly rather than assuming the old price.

## License

MIT — see [LICENSE](./LICENSE).
