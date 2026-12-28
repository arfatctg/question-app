"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import {
  buildPaymentSubmittedInstitutionEmail,
  buildPaymentSubmittedMasterEmail,
} from "@/lib/email-templates";
import { env } from "@/lib/env";
import { getPlatformSupportEmail, sendMail } from "@/lib/mailer";
import { paymentProviders } from "@/lib/payments";
import {
  calculateBundlePriceBdt,
  calculateCustomPriceBdt,
  parseEntitlements,
  type SubscriptionEntitlements,
} from "@/lib/plan-pricing";
import { loadPlanPricingConfig } from "@/lib/plan-pricing-server";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";

export type PurchaseResult =
  | { ok: true; paymentId: string; redirectUrl?: string }
  | { error: string };

async function startPiprapayCheckout(params: {
  paymentId: string;
  institutionId: string;
  amountBdt: number;
  description: string;
  fallbackError: string;
}): Promise<PurchaseResult> {
  const appUrl = env().APP_URL;
  try {
    const initiated = await paymentProviders.PIPRAPAY.createPayment({
      invoiceId: params.paymentId,
      institutionId: params.institutionId,
      amountBdt: params.amountBdt,
      currency: "BDT",
      description: params.description,
      successUrl: `${appUrl}/settings/subscription?payment=${params.paymentId}`,
      cancelUrl: `${appUrl}/settings/subscription?cancelled=1`,
    });
    await db.payment.update({
      where: { id: params.paymentId },
      data: { providerRef: initiated.providerRef },
    });
    revalidatePath("/settings/subscription");
    return {
      ok: true,
      paymentId: params.paymentId,
      redirectUrl: initiated.redirectUrl,
    };
  } catch (err) {
    await db.payment.update({
      where: { id: params.paymentId },
      data: { status: "FAILED" },
    });
    return {
      error: err instanceof Error ? err.message : params.fallbackError,
    };
  }
}

export async function submitPlanPurchaseRequest(input: {
  entitlements: SubscriptionEntitlements;
  method: "MANUAL" | "PIPRAPAY";
  transactionId?: string;
  notes?: string;
}): Promise<PurchaseResult> {
  const t = await getT();
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.subscriptionView);

  const ent = parseEntitlements(input.entitlements);
  if (!ent) return { error: t("Invalid plan selection.") };

  const config = await loadPlanPricingConfig();
  let amountBdt = 0;

  if (ent.mode === "BUNDLE") {
    const groups = ent.classGroups ?? [];
    if (groups.length === 0 && !ent.resultCardEnabled && !ent.attendanceEnabled) {
      return { error: t("Select at least one class group or add-on module.") };
    }
    amountBdt = calculateBundlePriceBdt(
      config,
      ent.tier ?? "STANDARD",
      groups,
      ent.resultCardEnabled,
      Boolean(ent.attendanceEnabled),
    );
  } else {
    const classIds = ent.allowedClassIds ?? [];
    const subjectsCount = ent.allowedSubjects?.length ?? 0;
    if (
      classIds.length === 0 &&
      subjectsCount === 0 &&
      !ent.resultCardEnabled &&
      !ent.attendanceEnabled
    ) {
      return { error: t("Select at least one class, subject, or add-on module.") };
    }
    const classRows =
      classIds.length > 0
        ? await db.class.findMany({
            where: { id: { in: classIds }, isActive: true },
            select: { level: true },
          })
        : [];
    amountBdt = calculateCustomPriceBdt(
      config,
      classRows,
      subjectsCount,
      ent.resultCardEnabled,
      Boolean(ent.attendanceEnabled),
    );
  }

  const txId = (input.transactionId ?? "").trim().slice(0, 80);
  if (input.method === "MANUAL" && !txId) {
    return { error: t("Enter your payment transaction ID or reference.") };
  }

  const usePiprapay =
    input.method === "PIPRAPAY" && paymentProviders.PIPRAPAY.configured();

  const payment = await db.payment.create({
    data: {
      institutionId: tenant.institution.id,
      provider: usePiprapay ? "PIPRAPAY" : "MANUAL",
      status: "PENDING",
      amountBdt,
      transactionId: txId || null,
      recordedById: tenant.user.id,
      metadata: {
        purchaseKind: "PLAN",
        entitlements: ent as unknown as Prisma.InputJsonObject,
        notes: (input.notes ?? "").trim().slice(0, 300) || null,
      },
    },
    select: { id: true },
  });

  if (usePiprapay) {
    return startPiprapayCheckout({
      paymentId: payment.id,
      institutionId: tenant.institution.id,
      amountBdt,
      description: `Plan purchase for ${tenant.institution.name}`,
      fallbackError: t("Payment not found."),
    });
  }

  await recordAudit({
    action: "purchase.plan_requested",
    entityType: "Payment",
    entityId: payment.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { amountBdt, transactionId: txId || null },
  });

  const addOnSuffix = [
    ent.resultCardEnabled ? "Result Card" : "",
    ent.attendanceEnabled ? "Attendance" : "",
  ]
    .filter(Boolean)
    .map((m) => ` + ${m}`)
    .join("");
  const planSummary =
    ent.mode === "BUNDLE"
      ? `${ent.tier ?? "Standard"} Bundle (${(ent.classGroups ?? []).join(", ")})${addOnSuffix}`
      : `Custom Plan${addOnSuffix}`;

  const [instRow, supportEmail] = await Promise.all([
    db.institution.findUnique({
      where: { id: tenant.institution.id },
      select: { email: true },
    }),
    getPlatformSupportEmail(),
  ]);

  const instRecipient = instRow?.email || tenant.user.email;
  if (instRecipient) {
    const instMail = await buildPaymentSubmittedInstitutionEmail({
      institutionName: tenant.institution.name,
      purchaseSummary: planSummary,
      amountBdt,
      transactionId: txId,
    });
    await sendMail({
      to: instRecipient,
      subject: instMail.subject,
      text: instMail.text,
      html: instMail.html,
      institutionId: tenant.institution.id,
      template: "payment_submitted_institution",
    });
  }
  if (supportEmail) {
    const masterMail = await buildPaymentSubmittedMasterEmail({
      institutionName: tenant.institution.name,
      purchaseSummary: planSummary,
      amountBdt,
      transactionId: txId,
      submittedBy: tenant.user.email,
      notes: (input.notes ?? "").trim() || null,
    });
    await sendMail({
      to: supportEmail,
      subject: masterMail.subject,
      text: masterMail.text,
      html: masterMail.html,
      institutionId: tenant.institution.id,
      template: "payment_submitted_master",
    });
  }

  revalidatePath("/settings/subscription");
  return { ok: true, paymentId: payment.id };
}

export async function submitCreditsPurchaseRequest(input: {
  credits: number;
  method: "MANUAL" | "PIPRAPAY";
  transactionId?: string;
  notes?: string;
}): Promise<PurchaseResult> {
  const t = await getT();
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.subscriptionView);

  const credits = Math.max(1, Math.min(1000, Math.round(input.credits || 1)));
  const config = await loadPlanPricingConfig();
  const amountBdt = credits * config.perSetQuestionPriceBdt;

  const txId = (input.transactionId ?? "").trim().slice(0, 80);
  if (input.method === "MANUAL" && !txId) {
    return { error: t("Enter your payment transaction ID or reference.") };
  }

  const usePiprapay =
    input.method === "PIPRAPAY" && paymentProviders.PIPRAPAY.configured();

  const payment = await db.payment.create({
    data: {
      institutionId: tenant.institution.id,
      provider: usePiprapay ? "PIPRAPAY" : "MANUAL",
      status: "PENDING",
      amountBdt,
      transactionId: txId || null,
      recordedById: tenant.user.id,
      metadata: {
        purchaseKind: "CREDITS",
        credits,
        notes: (input.notes ?? "").trim().slice(0, 300) || null,
      },
    },
    select: { id: true },
  });

  if (usePiprapay) {
    return startPiprapayCheckout({
      paymentId: payment.id,
      institutionId: tenant.institution.id,
      amountBdt,
      description: `${credits} paper credits for ${tenant.institution.name}`,
      fallbackError: t("Payment not found."),
    });
  }

  await recordAudit({
    action: "purchase.credits_requested",
    entityType: "Payment",
    entityId: payment.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { credits, amountBdt, transactionId: txId || null },
  });

  const creditsSummary = `${credits} Paper Credit${credits === 1 ? "" : "s"}`;
  const [instRow, supportEmail] = await Promise.all([
    db.institution.findUnique({
      where: { id: tenant.institution.id },
      select: { email: true },
    }),
    getPlatformSupportEmail(),
  ]);

  const instRecipient = instRow?.email || tenant.user.email;
  if (instRecipient) {
    const instMail = await buildPaymentSubmittedInstitutionEmail({
      institutionName: tenant.institution.name,
      purchaseSummary: creditsSummary,
      amountBdt,
      transactionId: txId,
    });
    await sendMail({
      to: instRecipient,
      subject: instMail.subject,
      text: instMail.text,
      html: instMail.html,
      institutionId: tenant.institution.id,
      template: "payment_submitted_institution",
    });
  }
  if (supportEmail) {
    const masterMail = await buildPaymentSubmittedMasterEmail({
      institutionName: tenant.institution.name,
      purchaseSummary: creditsSummary,
      amountBdt,
      transactionId: txId,
      submittedBy: tenant.user.email,
      notes: (input.notes ?? "").trim() || null,
    });
    await sendMail({
      to: supportEmail,
      subject: masterMail.subject,
      text: masterMail.text,
      html: masterMail.html,
      institutionId: tenant.institution.id,
      template: "payment_submitted_master",
    });
  }

  revalidatePath("/settings/subscription");
  return { ok: true, paymentId: payment.id };
}
