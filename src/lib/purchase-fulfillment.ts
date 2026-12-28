import type { Prisma } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { buildPaymentApprovedEmail } from "@/lib/email-templates";
import { sendMail } from "@/lib/mailer";
import { parseEntitlements } from "@/lib/plan-pricing";
import { formatDate } from "@/lib/subscription-status";

export async function fulfillPurchasePayment(
  paymentId: string,
  actorId?: string | null,
): Promise<{ ok: true } | { error: string }> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: {
      id: true,
      institutionId: true,
      status: true,
      amountBdt: true,
      metadata: true,
      subscriptionId: true,
      invoiceId: true,
      institution: { select: { name: true, email: true } },
      recordedBy: { select: { email: true } },
    },
  });
  if (!payment) return { error: "Payment not found." };
  if (payment.status === "SUCCEEDED") return { ok: true };

  const meta =
    payment.metadata && typeof payment.metadata === "object"
      ? (payment.metadata as Record<string, unknown>)
      : {};
  const kind = meta.purchaseKind;
  const now = new Date();

  if (kind === "CREDITS") {
    const credits =
      typeof meta.credits === "number" && Number.isFinite(meta.credits)
        ? Math.max(1, Math.round(meta.credits))
        : 0;
    if (credits <= 0) return { error: "Invalid credit quantity on payment." };

    await db.$transaction([
      db.institution.update({
        where: { id: payment.institutionId },
        data: { paperCredits: { increment: credits } },
      }),
      db.payment.update({
        where: { id: payment.id },
        data: { status: "SUCCEEDED", paidAt: now },
      }),
    ]);

    await recordAudit({
      action: "purchase.credits_fulfilled",
      entityType: "Payment",
      entityId: payment.id,
      institutionId: payment.institutionId,
      actorId: actorId ?? null,
      metadata: { credits, amountBdt: payment.amountBdt },
    });

    const recipient = payment.institution.email || payment.recordedBy?.email;
    if (recipient) {
      const approvedEmail = await buildPaymentApprovedEmail({
        institutionName: payment.institution.name,
        purchaseSummary: `${credits} Paper Credit${credits === 1 ? "" : "s"}`,
        amountBdt: payment.amountBdt,
      });
      await sendMail({
        to: recipient,
        subject: approvedEmail.subject,
        text: approvedEmail.text,
        html: approvedEmail.html,
        institutionId: payment.institutionId,
        template: "payment_approved",
      });
    }
    return { ok: true };
  }

  if (kind === "PLAN") {
    const entitlements = parseEntitlements(meta.entitlements);
    if (!entitlements) return { error: "Invalid plan entitlements on payment." };

    const days = 365;
    const end = new Date(now.getTime() + days * 86_400_000);

    let basePlan = await db.plan.findFirst({
      where: { code: "modular-plan" },
      select: { id: true },
    });
    if (!basePlan) {
      basePlan = await db.plan.create({
        data: {
          code: "modular-plan",
          name: "Modular Subscription",
          description: "Class-group and custom modular subscription.",
          priceBdt: 0,
          durationDays: 365,
          trialDays: 0,
          isActive: false,
        },
        select: { id: true },
      });
    }

    await db.subscription.updateMany({
      where: {
        institutionId: payment.institutionId,
        status: { in: ["TRIAL", "ACTIVE", "PAST_DUE"] },
      },
      data: { status: "EXPIRED" },
    });

    const sub = await db.subscription.create({
      data: {
        institutionId: payment.institutionId,
        planId: basePlan.id,
        status: "ACTIVE",
        startedAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: end,
        entitlements: entitlements as unknown as Prisma.InputJsonObject,
        notes: typeof meta.notes === "string" ? meta.notes : null,
        createdById: actorId ?? null,
      },
      select: { id: true },
    });

    const invoiceNumber = `INV-${now.getFullYear()}-${String(Date.now()).slice(-6)}`;
    const invoice = await db.invoice.create({
      data: {
        institutionId: payment.institutionId,
        subscriptionId: sub.id,
        number: invoiceNumber,
        amountBdt: payment.amountBdt,
        status: "PAID",
        paidAt: now,
      },
      select: { id: true },
    });

    await Promise.all([
      db.institution.update({
        where: { id: payment.institutionId },
        data: { subscriptionEndsAt: end, trialEndsAt: null },
      }),
      db.payment.update({
        where: { id: payment.id },
        data: {
          status: "SUCCEEDED",
          paidAt: now,
          subscriptionId: sub.id,
          invoiceId: invoice.id,
        },
      }),
    ]);

    await recordAudit({
      action: "purchase.plan_fulfilled",
      entityType: "Payment",
      entityId: payment.id,
      institutionId: payment.institutionId,
      actorId: actorId ?? null,
      metadata: {
        subscriptionId: sub.id,
        invoiceId: invoice.id,
        amountBdt: payment.amountBdt,
      },
    });

    const recipient = payment.institution.email || payment.recordedBy?.email;
    if (recipient) {
      const addOnSuffix = [
        entitlements.resultCardEnabled ? "Result Card" : "",
        entitlements.attendanceEnabled ? "Attendance" : "",
      ]
        .filter(Boolean)
        .map((m) => ` + ${m}`)
        .join("");
      const summary =
        entitlements.mode === "BUNDLE"
          ? `${entitlements.tier ?? "Standard"} Bundle (${(entitlements.classGroups ?? []).join(", ")})${addOnSuffix}`
          : `Custom Subscription${addOnSuffix}`;
      const approvedEmail = await buildPaymentApprovedEmail({
        institutionName: payment.institution.name,
        purchaseSummary: summary,
        amountBdt: payment.amountBdt,
        invoiceNumber,
        validUntilFormatted: formatDate(end),
      });
      await sendMail({
        to: recipient,
        subject: approvedEmail.subject,
        text: approvedEmail.text,
        html: approvedEmail.html,
        institutionId: payment.institutionId,
        template: "payment_approved",
      });
    }
    return { ok: true };
  }

  // Fallback for non-modular payments
  await db.payment.update({
    where: { id: payment.id },
    data: { status: "SUCCEEDED", paidAt: now },
  });
  return { ok: true };
}
