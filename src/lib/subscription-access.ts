import { cache } from "react";
import type { SubscriptionStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
  accessLevel,
  DAY,
  GRACE_DAYS,
  periodEndOf,
  type AccessLevel,
} from "@/lib/subscription-state";
import { formatDate } from "@/lib/subscription-status";

export { GRACE_DAYS, type AccessLevel };

export type SubscriptionAccess = {
  level: AccessLevel;
  status: SubscriptionStatus | "NONE";
  planId: string | null;
  planName: string | null;
  periodEnd: Date | null;
  graceEndsAt: Date | null;
  readOnly: boolean;
};

const NO_SUBSCRIPTION: SubscriptionAccess = {
  level: "READ_ONLY",
  status: "NONE",
  planId: null,
  planName: null,
  periodEnd: null,
  graceEndsAt: null,
  readOnly: true,
};

export const getSubscriptionAccess = cache(
  async (institutionId: string): Promise<SubscriptionAccess> => {
    const subscription = await db.subscription.findFirst({
      where: { institutionId },
      orderBy: [{ createdAt: "desc" }],
      select: {
        status: true,
        currentPeriodEnd: true,
        trialEndsAt: true,
        plan: { select: { id: true, name: true } },
      },
    });
    if (!subscription) return NO_SUBSCRIPTION;

    const level = accessLevel(subscription);
    const periodEnd = periodEndOf(subscription);

    return {
      level,
      status: subscription.status,
      planId: subscription.plan.id,
      planName: subscription.plan.name,
      periodEnd,
      graceEndsAt:
        level === "GRACE"
          ? new Date(periodEnd.getTime() + GRACE_DAYS * DAY)
          : null,
      readOnly: level === "READ_ONLY",
    };
  },
);

export function readOnlyMessage(access: SubscriptionAccess): string {
  if (access.status === "NONE") {
    return "This institution has no subscription on record. The platform team can start a plan before anything new is created.";
  }
  if (access.status === "CANCELLED") {
    return `The ${access.planName ?? "subscription"} plan has been cancelled, so the workspace is read-only. Existing papers can still be viewed and exported.`;
  }
  return `The ${access.planName ?? "subscription"} plan ended on ${access.periodEnd ? formatDate(access.periodEnd) : "its renewal date"}, so the workspace is read-only. Existing papers can still be viewed and exported.`;
}

export type WriteAccess =
  | { ok: true; access: SubscriptionAccess }
  | { ok: false; error: string; access: SubscriptionAccess };

/** Server-side gate for every institution mutation. */
export async function requireWriteAccess(
  institutionId: string,
): Promise<WriteAccess> {
  const access = await getSubscriptionAccess(institutionId);
  if (access.readOnly) {
    return { ok: false, error: readOnlyMessage(access), access };
  }
  return { ok: true, access };
}
