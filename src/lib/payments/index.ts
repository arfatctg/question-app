import { piprapayProvider } from "./piprapay";
import type { PaymentProvider } from "./provider";

export const paymentProviders: Record<"PIPRAPAY", PaymentProvider> = {
  PIPRAPAY: piprapayProvider,
};

export type {
  ParsedWebhook,
  PaymentInitiation,
  PaymentIntent,
  PaymentProvider,
  WebhookRequest,
  WebhookStatus,
} from "./provider";
