import { NextResponse } from "next/server";
import type { PaymentStatus } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { paymentProviders } from "@/lib/payments";
import { fulfillPurchasePayment } from "@/lib/purchase-fulfillment";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const provider = paymentProviders.PIPRAPAY;
  if (!provider.configured()) {
    return NextResponse.json(
      { error: "PipraPay is not configured." },
      { status: 503 },
    );
  }

  const webhook = { headers: request.headers, rawBody: await request.text() };

  if (!provider.verifyWebhookSignature(webhook)) {
    logger.warn("payments.piprapay.bad_signature");
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let event;
  try {
    event = provider.parseWebhook(webhook);
  } catch (error) {
    logger.warn("payments.piprapay.bad_payload", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: "Malformed webhook payload." },
      { status: 400 },
    );
  }

  // References are created by the checkout flow, which is not enabled yet, so
  // an unknown id is acknowledged rather than retried by the provider.
  const payment = await db.payment.findFirst({
    where: { provider: "PIPRAPAY", providerRef: event.providerRef },
    select: {
      id: true,
      institutionId: true,
      status: true,
      amountBdt: true,
    },
  });
  if (!payment) {
    logger.warn("payments.piprapay.unknown_reference", {
      providerRef: event.providerRef,
    });
    return NextResponse.json({ ok: true, ignored: true });
  }

  if (event.amountBdt !== null && event.amountBdt !== payment.amountBdt) {
    logger.warn("payments.piprapay.amount_mismatch", {
      providerRef: event.providerRef,
      expected: payment.amountBdt,
      received: event.amountBdt,
    });
    return NextResponse.json({ ok: true, ignored: true });
  }

  const status: PaymentStatus | null =
    event.status === "PENDING" ? null : event.status;

  if (status && payment.status !== status) {
    if (status === "SUCCEEDED") {
      await fulfillPurchasePayment(payment.id);
      if (event.transactionId) {
        await db.payment.update({
          where: { id: payment.id },
          data: { transactionId: event.transactionId },
        });
      }
    } else {
      await db.payment.update({
        where: { id: payment.id },
        data: {
          status,
          transactionId: event.transactionId ?? undefined,
        },
      });
    }
  }

  await recordAudit({
    action: "payment.webhook.received",
    entityType: "Payment",
    entityId: payment.id,
    institutionId: payment.institutionId,
    metadata: {
      provider: "PIPRAPAY",
      providerRef: event.providerRef,
      status: event.status,
    },
  });

  return NextResponse.json({ ok: true });
}
