import { cache } from "react";
import type { InvoiceStatus } from "@prisma/client";
import { db } from "@/lib/db";
import type { SubscriptionSummary } from "@/lib/subscription-status";

export type InvoiceSummary = {
  id: string;
  number: string;
  status: InvoiceStatus;
  amountBdt: number;
  issuedAt: Date;
  paidAt: Date | null;
  planName: string;
};

/** Invoices are always filtered by the tenant's own institution id. */
export const loadInvoices = cache(
  async (institutionId: string): Promise<InvoiceSummary[]> => {
    const rows = await db.invoice.findMany({
      where: { institutionId },
      orderBy: { issuedAt: "desc" },
      take: 50,
      select: {
        id: true,
        number: true,
        status: true,
        amountBdt: true,
        issuedAt: true,
        paidAt: true,
        notes: true,
        subscription: { select: { plan: { select: { name: true } } } },
      },
    });

    return rows.map(({ subscription, notes, ...invoice }) => ({
      ...invoice,
      planName:
        notes && notes.startsWith("Limit top-up:")
          ? notes
          : subscription.plan.name,
    }));
  },
);

/**
 * The live subscription for one institution. Always keyed by the tenant's own
 * id — never by a value supplied by the browser.
 */
export const loadSubscription = cache(
  async (institutionId: string): Promise<SubscriptionSummary | null> => {
    const subscription = await db.subscription.findFirst({
      where: {
        institutionId,
        status: { not: "EXPIRED" },
      },
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        status: true,
        currentPeriodEnd: true,
        trialEndsAt: true,
        cancelAtPeriodEnd: true,
        plan: {
          select: {
            code: true,
            name: true,
            priceBdt: true,
            durationDays: true,
            maxQuestions: true,
            maxPapers: true,
            maxStaff: true,
          },
        },
      },
    });
    if (!subscription) return null;

    const [questionCount, paperCount, staffCount] = await Promise.all([
      db.question.count({
        where: { institutionId, deletedAt: null },
      }),
      db.paper.count({
        where: { institutionId, deletedAt: null },
      }),
      db.membership.count({
        where: { institutionId, status: "ACTIVE" },
      }),
    ]);

    return {
      id: subscription.id,
      status: subscription.status,
      planName: subscription.plan.name,
      planCode: subscription.plan.code,
      priceBdt: subscription.plan.priceBdt,
      durationDays: subscription.plan.durationDays,
      currentPeriodEnd: subscription.currentPeriodEnd,
      trialEndsAt: subscription.trialEndsAt,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      maxQuestions: subscription.plan.maxQuestions,
      maxPapers: subscription.plan.maxPapers,
      maxStaff: subscription.plan.maxStaff,
      questionCount,
      paperCount,
      staffCount,
    };
  },
);
