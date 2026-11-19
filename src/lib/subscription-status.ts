import type { SubscriptionStatus } from "@prisma/client";
import { formatDate as formatLocalizedDate } from "@/i18n/format";
import type { Locale } from "@/i18n/locales";
import { makeTranslate } from "@/i18n/translate";
import {
  accessLevel,
  DAY,
  GRACE_DAYS,
  periodEndOf,
} from "@/lib/subscription-state";

export type SubscriptionSummary = {
  id: string;
  status: SubscriptionStatus;
  planName: string;
  planCode: string;
  priceBdt: number;
  durationDays: number;
  currentPeriodEnd: Date;
  trialEndsAt: Date | null;
  cancelAtPeriodEnd: boolean;
  maxQuestions: number | null;
  maxPapers: number | null;
  maxStaff: number | null;
  questionCount: number;
  paperCount: number;
  staffCount: number;
};

export type SubscriptionNotice = {
  tone: "warning" | "danger" | "info";
  title: string;
  detail: string;
};

export function daysUntil(date: Date, now = new Date()) {
  return Math.ceil((date.getTime() - now.getTime()) / DAY);
}

/**
 * The row's status is only as fresh as the last job that touched it, so the
 * effective state is derived from the dates as well.
 */
export function effectiveStatus(
  summary: SubscriptionSummary,
  now = new Date(),
): SubscriptionStatus {
  if (summary.status === "CANCELLED" || summary.status === "PAST_DUE") {
    return summary.status;
  }
  if (summary.currentPeriodEnd.getTime() <= now.getTime()) return "EXPIRED";
  if (
    summary.status === "TRIAL" &&
    summary.trialEndsAt &&
    summary.trialEndsAt.getTime() <= now.getTime()
  ) {
    return "EXPIRED";
  }
  return summary.status;
}

export function subscriptionNotice(
  summary: SubscriptionSummary | null,
  now = new Date(),
  locale: Locale = "en",
): SubscriptionNotice | null {
  const t = makeTranslate(locale);
  const date = (value: Date) => formatLocalizedDate(locale, value);

  if (!summary) {
    return {
      tone: "danger",
      title: t("No active plan"),
      detail: t(
        "This institution has no subscription on record. Ask the platform team to activate a plan before creating papers.",
      ),
    };
  }

  const level = accessLevel(summary, now);
  const periodEnd = periodEndOf(summary);
  const term = summary.status === "TRIAL" ? t("trial") : t("plan");

  if (level === "READ_ONLY") {
    if (summary.status === "CANCELLED") {
      return {
        tone: "danger",
        title: t("Subscription cancelled"),
        detail: t(
          "The {plan} plan was cancelled on {date}, so the workspace is read-only. Existing papers can still be viewed, printed and exported.",
          { plan: summary.planName, date: date(periodEnd) },
        ),
      };
    }
    return {
      tone: "danger",
      title: t("Read-only mode"),
      detail: t(
        "The {plan} {term} ended on {date} and the grace period is over. Existing papers can still be viewed, printed and exported; contact the platform team to renew.",
        { plan: summary.planName, term, date: date(periodEnd) },
      ),
    };
  }

  if (level === "GRACE") {
    const graceEndsAt = new Date(periodEnd.getTime() + GRACE_DAYS * DAY);
    const graceLeft = daysUntil(graceEndsAt, now);
    const days = t.plural(graceLeft, {
      one: "{count} day",
      other: "{count} days",
    });
    if (summary.status === "PAST_DUE") {
      return {
        tone: "danger",
        title: t("Payment overdue · {days} of grace left", { days }),
        detail: t(
          "The {plan} plan ended on {date}. You can still create and edit until {until}, then the workspace becomes read-only.",
          {
            plan: summary.planName,
            date: date(periodEnd),
            until: date(graceEndsAt),
          },
        ),
      };
    }
    return {
      tone: "warning",
      title: t("Grace period · {days} left", { days }),
      detail: t(
        "The {plan} {term} ended on {date}. You can still create and edit until {until}, then the workspace becomes read-only. Existing papers stay available to print and export.",
        {
          plan: summary.planName,
          term,
          date: date(periodEnd),
          until: date(graceEndsAt),
        },
      ),
    };
  }

  if (summary.status === "PAST_DUE") {
    return {
      tone: "danger",
      title: t("Payment overdue"),
      detail: t(
        "Payment for the {plan} plan is overdue. Renew before {date} to avoid a lapse.",
        { plan: summary.planName, date: date(periodEnd) },
      ),
    };
  }

  const left = daysUntil(periodEnd, now);
  if (summary.status === "TRIAL") {
    if (left <= 7) {
      return {
        tone: "warning",
        title: t.plural(left, {
          one: "Trial ends in {count} day",
          other: "Trial ends in {count} days",
        }),
        detail: t(
          "Enjoy the {plan} plan until {date}, then choose a yearly package to continue.",
          { plan: summary.planName, date: date(periodEnd) },
        ),
      };
    }
    return null;
  }

  if (left <= 7) {
    return {
      tone: "warning",
      title:
        left <= 0
          ? t("Plan ends today")
          : t.plural(left, {
              one: "Plan ends in {count} day",
              other: "Plan ends in {count} days",
            }),
      detail: t("The {plan} plan is due for renewal on {date}.", {
        plan: summary.planName,
        date: date(periodEnd),
      }),
    };
  }

  return null;
}

export function limitReached(used: number, limit: number | null) {
  if (!limit || limit <= 0) return false;
  return used >= limit;
}

export function usagePercent(used: number, limit: number | null) {
  if (!limit || limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export function formatDate(date: Date, locale: Locale = "en") {
  return formatLocalizedDate(locale, date);
}
