import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import type {
  ParsedWebhook,
  PaymentInitiation,
  PaymentIntent,
  PaymentProvider,
  WebhookRequest,
  WebhookStatus,
} from "./provider";

const REQUEST_TIMEOUT_MS = 15_000;

const STATUS_MAP: Record<string, WebhookStatus> = {
  completed: "SUCCEEDED",
  success: "SUCCEEDED",
  succeeded: "SUCCEEDED",
  failed: "FAILED",
  cancelled: "FAILED",
  refunded: "REFUNDED",
  pending: "PENDING",
};

type PiprapayConfig = {
  baseUrl: string;
  apiKey: string;
  secretKey: string;
  webhookSecret: string;
};

export function piprapayConfig(): PiprapayConfig | null {
  const {
    PIPRAPAY_API_KEY,
    PIPRAPAY_BASE_URL,
    PIPRAPAY_SECRET_KEY,
    PIPRAPAY_WEBHOOK_SECRET,
  } = env();
  if (
    !PIPRAPAY_BASE_URL ||
    !PIPRAPAY_API_KEY ||
    !PIPRAPAY_SECRET_KEY ||
    !PIPRAPAY_WEBHOOK_SECRET
  ) {
    return null;
  }
  return {
    baseUrl: PIPRAPAY_BASE_URL.replace(/\/+$/, ""),
    apiKey: PIPRAPAY_API_KEY,
    secretKey: PIPRAPAY_SECRET_KEY,
    webhookSecret: PIPRAPAY_WEBHOOK_SECRET,
  };
}

/**
 * PipraPay does not publish a stable signing scheme yet, so the adapter treats
 * the `piprapay-signature` header as a hex HMAC-SHA256 of the raw body. Confirm
 * this against their documentation before enabling live keys.
 */
export function signPiprapayWebhook(rawBody: string, secret: string) {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function matchesPiprapaySignature(
  rawBody: string,
  secret: string,
  signature: string | null,
) {
  if (!signature) return false;
  const given = Buffer.from(signature.trim().toLowerCase());
  const expected = Buffer.from(signPiprapayWebhook(rawBody, secret));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function amountOrNull(value: unknown) {
  const amount = typeof value === "string" ? Number(value) : value;
  return typeof amount === "number" && Number.isFinite(amount) ? amount : null;
}

export const piprapayProvider: PaymentProvider = {
  key: "PIPRAPAY",
  label: "PipraPay",

  configured() {
    return piprapayConfig() !== null;
  },

  async createPayment(intent: PaymentIntent): Promise<PaymentInitiation> {
    const config = piprapayConfig();
    if (!config) throw new Error("PipraPay is not configured.");

    const response = await fetch(`${config.baseUrl}/api/v1/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "API-KEY": config.apiKey,
        "SECRET-KEY": config.secretKey,
      },
      body: JSON.stringify({
        amount: intent.amountBdt,
        currency: intent.currency,
        description: intent.description,
        return_url: intent.successUrl,
        cancel_url: intent.cancelUrl,
        webhook_url: `${env().APP_URL}/api/payments/piprapay/webhook`,
        metadata: {
          invoiceId: intent.invoiceId,
          institutionId: intent.institutionId,
          ...intent.metadata,
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const payload: unknown = await response.json().catch(() => null);
    const data = isRecord(payload) ? payload : {};
    const providerRef = textOrNull(data.pp_id);
    const redirectUrl = textOrNull(data.pp_url);
    const accepted = data.status === true || data.status === "true";

    if (!response.ok || !accepted || !providerRef || !redirectUrl) {
      throw new Error(
        textOrNull(data.message) ??
          `PipraPay rejected the payment request (${response.status}).`,
      );
    }

    return { providerRef, redirectUrl };
  },

  verifyWebhookSignature({ headers, rawBody }: WebhookRequest) {
    const config = piprapayConfig();
    const signature =
      headers.get("piprapay-signature") ?? headers.get("x-piprapay-signature");
    if (!config) return false;

    return matchesPiprapaySignature(
      rawBody,
      config.webhookSecret,
      signature,
    );
  },

  parseWebhook({ rawBody }: WebhookRequest): ParsedWebhook {
    const payload: unknown = JSON.parse(rawBody);
    if (!isRecord(payload)) {
      throw new Error("PipraPay webhook payload is not an object.");
    }

    const providerRef = textOrNull(payload.pp_id) ?? textOrNull(payload.id);
    if (!providerRef) {
      throw new Error("PipraPay webhook is missing the payment id.");
    }

    const rawStatus = textOrNull(payload.status)?.toLowerCase() ?? "";
    const status = STATUS_MAP[rawStatus];
    if (!status) {
      throw new Error(`Unrecognized PipraPay status: ${rawStatus || "missing"}.`);
    }

    const metadata = isRecord(payload.metadata) ? payload.metadata : {};

    return {
      providerRef,
      status,
      amountBdt: amountOrNull(payload.amount),
      transactionId:
        textOrNull(payload.transaction_id) ?? textOrNull(payload.txn_id),
      invoiceId: textOrNull(metadata.invoiceId),
      institutionId: textOrNull(metadata.institutionId),
      raw: payload,
    };
  },
};
