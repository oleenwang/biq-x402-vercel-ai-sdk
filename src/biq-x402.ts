/**
 * Minimal x402 v2 paid-GET client for the Blockchain IQ data API.
 *
 * The payer signs an EIP-3009 transferWithAuthorization for native USDC on Base
 * (eip155:8453). Settlement is submitted by the seller's facilitator, so the
 * payer wallet only needs USDC on Base, not ETH.
 */
import { ExactEvmScheme } from "@x402/evm";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { privateKeyToAccount, type LocalAccount } from "viem/accounts";

export const BIQ_BASE_URL = "https://www.blockchainiq.co/api/x402/v1";
export const BIQ_BASE_NETWORK = "eip155:8453" as const;
/** USDC on Base mainnet, 6 decimals. */
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
/** Blockchain IQ's Base payout address advertised in its live 402 challenge. */
export const BIQ_BASE_PAY_TO = "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e" as const;
/**
 * Default per-call spending ceiling in USD, enforced by the x402 client before
 * it creates (signs) a payment payload. $0.05 covers all three BIQ tools at
 * their list prices verified on 2026-12-17: /brief $0.01, /stablecoins $0.02,
 * /event-risk $0.05. Override explicitly for a deliberately pricier resource.
 */
export const BIQ_DEFAULT_MAX_USD_PER_CALL = "$0.05";

export interface BiqPaidFetchOptions {
  /** 0x-prefixed 32-byte EVM private key. Defaults to process.env.BIQ_PRIVATE_KEY. */
  privateKey?: `0x${string}`;
  /** Override fetch (tests, proxies). Defaults to globalThis.fetch. */
  fetchImpl?: typeof globalThis.fetch;
  /** Base URL override. Defaults to BIQ_BASE_URL. */
  baseUrl?: string;
  /**
   * Maximum USD value this client will authorize for one call, e.g. "$0.05"
   * or 0.05. Enforced by @x402/core spend controls before signing. Defaults to
   * BIQ_DEFAULT_MAX_USD_PER_CALL. A challenge above the ceiling is refused
   * with nothing signed; raise it explicitly if you trust a higher price.
   */
  maxAmountPerPayment?: string | number;
  /**
   * Base USDC pay-to addresses this client will pay. Defaults to
   * [BIQ_BASE_PAY_TO]. A challenge naming any other recipient is refused
   * before signing.
   */
  allowedPayTo?: readonly string[];
}

export interface BiqPaidResponse<T = unknown> {
  path: string;
  url: string;
  status: number;
  /** Parsed JSON body returned by Blockchain IQ after payment settles. */
  data: T;
  /** Raw `PAYMENT-RESPONSE` / `X-PAYMENT-RESPONSE` header, if present. */
  paymentResponse: string | null;
  /** Settlement transaction hash decoded from the payment response, if present. */
  transaction: string | null;
  /** Network reported by the payment response, if present. */
  network: string | null;
  /** Payer address derived from the key (no secrets). */
  payer: `0x${string}`;
}

interface DecodedPaymentResponse {
  transaction: string | null;
  network: string | null;
  success: boolean | null;
}

function decodePaymentResponse(header: string | null): DecodedPaymentResponse {
  if (!header) return { transaction: null, network: null, success: null };
  try {
    const json = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Record<string, unknown>;
    const transaction = typeof json.transaction === "string" ? json.transaction : null;
    // v2 receipts wrap fields under `settlement` on some facilitators.
    const nested = (json.settlement ?? {}) as Record<string, unknown>;
    const nestedTx = typeof nested.transaction === "string" ? nested.transaction : null;
    const network = typeof json.network === "string" ? json.network : null;
    const success = typeof json.success === "boolean" ? json.success : null;
    return { transaction: transaction ?? nestedTx, network, success };
  } catch {
    return { transaction: null, network: null, success: null };
  }
}

/**
 * Create a configured x402 v2 payment client + wrapped fetch for Base USDC.
 * Throws early when no usable private key is configured, so a tool never
 * silently falls back to an unpaid request.
 */
export function createBiqPaidFetch(options: BiqPaidFetchOptions = {}) {
  const pk = options.privateKey ?? (process.env.BIQ_PRIVATE_KEY as `0x${string}` | undefined);
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    throw new Error(
      "BIQ_PRIVATE_KEY is missing or malformed. Set it to a 0x-prefixed 32-byte EVM private key for a Base wallet that holds a little USDC. Never commit the key.",
    );
  }
  const account: LocalAccount = privateKeyToAccount(pk);
  const allowedPayTo = (options.allowedPayTo ?? [BIQ_BASE_PAY_TO]).map((a) => a.toLowerCase());
  if (allowedPayTo.length === 0) throw new Error("allowedPayTo must contain at least one Base address.");
  for (const address of allowedPayTo) {
    if (!/^0x[0-9a-f]{40}$/.test(address)) {
      throw new Error(`allowedPayTo contains a malformed EVM address: ${address}`);
    }
  }
  const maxAmountPerPayment = options.maxAmountPerPayment ?? BIQ_DEFAULT_MAX_USD_PER_CALL;
  const client = new x402Client()
    .register(BIQ_BASE_NETWORK, new ExactEvmScheme(account as never))
    // Spend control: only default assets are allowed, and the USD value of a
    // single payment may not exceed this ceiling (default $0.05).
    .setSpendControls({ maxAmountPerPayment })
    // Pin the rail this integration advertises: exact, Base, USDC on Base, and
    // only the configured recipients. Anything else is refused before signing.
    .registerPolicy((_version, requirements) =>
      requirements.filter(
        (r) =>
          r.scheme === "exact" &&
          r.network === BIQ_BASE_NETWORK &&
          r.asset.toLowerCase() === BASE_USDC.toLowerCase() &&
          typeof r.payTo === "string" &&
          allowedPayTo.includes(r.payTo.toLowerCase()),
      ),
    );
  const baseFetch = options.fetchImpl ?? globalThis.fetch;
  const fetchWithPayment = wrapFetchWithPayment(baseFetch, client);
  return { account, fetchWithPayment, baseUrl: options.baseUrl ?? BIQ_BASE_URL, allowedPayTo, maxAmountPerPayment };
}

/**
 * GET one Blockchain IQ resource, paying the x402 v2 challenge in USDC on Base.
 * @param path resource path relative to the catalog, e.g. "/brief"
 */
export async function biqPaidGet<T = unknown>(
  path: string,
  options: BiqPaidFetchOptions = {},
): Promise<BiqPaidResponse<T>> {
  if (!path.startsWith("/")) throw new Error("path must start with '/'");
  const { account, fetchWithPayment, baseUrl } = createBiqPaidFetch(options);
  const url = baseUrl.replace(/\/+$/, "") + path;
  const response = await fetchWithPayment(url, { method: "GET", headers: { Accept: "application/json" } });
  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 2000) };
  }
  if (!response.ok) {
    throw new Error(`Blockchain IQ ${path} returned HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  const header =
    response.headers.get("payment-response") ??
    response.headers.get("x-payment-response") ??
    response.headers.get("PAYMENT-RESPONSE");
  const decoded = decodePaymentResponse(header);
  if (decoded.success === false) {
    throw new Error(
      `Blockchain IQ ${path} returned HTTP ${response.status}, but the x402 settlement receipt reports success=false: ${header}`,
    );
  }
  return {
    path,
    url,
    status: response.status,
    data: data as T,
    paymentResponse: header,
    transaction: decoded.transaction,
    network: decoded.network,
    payer: account.address,
  };
}
