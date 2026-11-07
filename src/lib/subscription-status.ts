import type { SubscriptionStatus } from "@prisma/client";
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
): SubscriptionNotice | null {
  if (!summary) {
    return {
      tone: "danger",
      title: "No active plan",
      detail:
        "This institution has no subscription on record. Ask the platform team to activate a plan before creating papers.",
    };
  }

  const level = accessLevel(summary, now);
  const periodEnd = periodEndOf(summary);
  const term = summary.status === "TRIAL" ? "trial" : "plan";

  if (level === "READ_ONLY") {
    if (summary.status === "CANCELLED") {
      return {
        tone: "danger",
        title: "Subscription cancelled",
        detail: `The ${summary.planName} plan was cancelled on ${formatDate(periodEnd)}, so the workspace is read-only. Existing papers can still be viewed, printed and exported.`,
      };
    }
    return {
      tone: "danger",
      title: "Read-only mode",
      detail: `The ${summary.planName} ${term} ended on ${formatDate(periodEnd)} and the grace period is over. Existing papers can still be viewed, printed and exported; contact the platform team to renew.`,
    };
  }

  if (level === "GRACE") {
    const graceEndsAt = new Date(periodEnd.getTime() + GRACE_DAYS * DAY);
    const graceLeft = daysUntil(graceEndsAt, now);
    const days = `${graceLeft} day${graceLeft === 1 ? "" : "s"}`;
    if (summary.status === "PAST_DUE") {
      return {
        tone: "danger",
        title: `Payment overdue · ${days} of grace left`,
        detail: `The ${summary.planName} plan ended on ${formatDate(periodEnd)}. You can still create and edit until ${formatDate(graceEndsAt)}, then the workspace becomes read-only.`,
      };
    }
    return {
      tone: "warning",
      title: `Grace period · ${days} left`,
      detail: `The ${summary.planName} ${term} ended on ${formatDate(periodEnd)}. You can still create and edit until ${formatDate(graceEndsAt)}, then the workspace becomes read-only. Existing papers stay available to print and export.`,
    };
  }

  if (summary.status === "PAST_DUE") {
    return {
      tone: "danger",
      title: "Payment overdue",
      detail: `Payment for the ${summary.planName} plan is overdue. Renew before ${formatDate(periodEnd)} to avoid a lapse.`,
    };
  }

  const left = daysUntil(periodEnd, now);
  if (summary.status === "TRIAL") {
    if (left <= 7) {
      return {
        tone: "warning",
        title: `Trial ends in ${left} day${left === 1 ? "" : "s"}`,
        detail: `Enjoy the ${summary.planName} plan until ${formatDate(periodEnd)}, then choose a yearly package to continue.`,
      };
    }
    return null;
  }

  if (left <= 7) {
    return {
      tone: "warning",
      title: left <= 0 ? "Plan ends today" : `Plan ends in ${left} day${left === 1 ? "" : "s"}`,
      detail: `The ${summary.planName} plan is due for renewal on ${formatDate(periodEnd)}.`,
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

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function formatDate(date: Date) {
  return dateFormatter.format(date);
}
