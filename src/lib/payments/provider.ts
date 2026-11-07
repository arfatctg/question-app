/**
 * Provider-neutral contract for online payments. The manual recording flow in
 * `master-actions` stays the source of truth until a provider is live; this
 * interface only describes how one would plug in.
 */
export type PaymentIntent = {
  invoiceId: string;
  institutionId: string;
  amountBdt: number;
  currency: "BDT";
  description: string;
  successUrl: string;
  cancelUrl: string;
  metadata?: Record<string, string>;
};

export type PaymentInitiation = {
  /** Provider-side id stored on Payment.providerRef for webhook matching. */
  providerRef: string;
  redirectUrl: string;
};

export type WebhookRequest = {
  headers: Headers;
  rawBody: string;
};

export type WebhookStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "REFUNDED";

export type ParsedWebhook = {
  providerRef: string;
  status: WebhookStatus;
  amountBdt: number | null;
  transactionId: string | null;
  invoiceId: string | null;
  institutionId: string | null;
  raw: unknown;
};

export interface PaymentProvider {
  readonly key: "PIPRAPAY";
  readonly label: string;
  /** False until every key the adapter needs is present. */
  configured(): boolean;
  createPayment(intent: PaymentIntent): Promise<PaymentInitiation>;
  verifyWebhookSignature(request: WebhookRequest): boolean;
  parseWebhook(request: WebhookRequest): ParsedWebhook;
}
