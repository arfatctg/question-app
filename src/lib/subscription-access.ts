import { cache } from "react";
import type { SubscriptionStatus } from "@prisma/client";
import type { Locale } from "@/i18n/locales";
import { getLocale } from "@/i18n/server";
import { makeTranslate } from "@/i18n/translate";
import { db } from "@/lib/db";
import { parseEntitlements, type PlanClassScope } from "@/lib/plan-pricing";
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

export function readOnlyMessage(
  access: SubscriptionAccess,
  locale: Locale = "en",
): string {
  const t = makeTranslate(locale);
  const plan = access.planName ?? t("subscription");
  if (access.status === "NONE") {
    return t(
      "This institution has no subscription on record. The platform team can start a plan before anything new is created.",
    );
  }
  if (access.status === "CANCELLED") {
    return t(
      "The {plan} plan has been cancelled, so the workspace is read-only. Existing papers can still be viewed and exported.",
      { plan },
    );
  }
  return t(
    "The {plan} plan ended on {date}, so the workspace is read-only. Existing papers can still be viewed and exported.",
    {
      plan,
      date: access.periodEnd
        ? formatDate(access.periodEnd, locale)
        : t("its renewal date"),
    },
  );
}

export type WriteAccess =
  | { ok: true; access: SubscriptionAccess }
  | { ok: false; error: string; access: SubscriptionAccess };

/** Server-side gate for every institution mutation. */
export async function requireWriteAccess(
  institutionId: string,
): Promise<WriteAccess> {
  const [access, locale] = await Promise.all([
    getSubscriptionAccess(institutionId),
    getLocale(),
  ]);
  if (access.readOnly) {
    return { ok: false, error: readOnlyMessage(access, locale), access };
  }
  return { ok: true, access };
}

/**
 * Class/subject scope granted by the institution's current active or trial
 * subscription. When no active plan exists (none, expired, cancelled, or
 * lapsed past grace), `noActivePlan` is true and every class is locked.
 */
export const getSubscriptionClassScope = cache(
  async (institutionId: string): Promise<PlanClassScope> => {
    const subscription = await db.subscription.findFirst({
      where: { institutionId },
      orderBy: [{ createdAt: "desc" }],
      select: {
        status: true,
        currentPeriodEnd: true,
        trialEndsAt: true,
        entitlements: true,
      },
    });
    if (!subscription || accessLevel(subscription) === "READ_ONLY") {
      return {
        noActivePlan: true,
        allClassesAllowed: false,
        allowedClassGroups: [],
        allowedClassIds: [],
        allowedSubjects: [],
      };
    }

    const ent = parseEntitlements(subscription.entitlements);
    if (!ent) {
      // Legacy plan without modular entitlements covers all classes.
      return {
        noActivePlan: false,
        allClassesAllowed: true,
        allowedClassGroups: [],
        allowedClassIds: [],
        allowedSubjects: [],
      };
    }

    if (ent.mode === "BUNDLE") {
      return {
        noActivePlan: false,
        allClassesAllowed: false,
        allowedClassGroups: ent.classGroups ?? [],
        allowedClassIds: [],
        allowedSubjects: [],
      };
    }

    return {
      noActivePlan: false,
      allClassesAllowed: false,
      allowedClassGroups: [],
      allowedClassIds: ent.allowedClassIds ?? [],
      allowedSubjects: ent.allowedSubjects ?? [],
    };
  },
);
