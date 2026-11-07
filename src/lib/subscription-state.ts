import type { SubscriptionStatus } from "@prisma/client";

/** Days a lapsed plan keeps write access before the workspace turns read-only. */
export const GRACE_DAYS = 7;

export const DAY = 24 * 60 * 60 * 1000;

/**
 * ACTIVE   — inside the paid or trial period.
 * GRACE    — the period ended within the last GRACE_DAYS; writes still allowed.
 * READ_ONLY — expired, cancelled or never subscribed; only reads and exports.
 */
export type AccessLevel = "ACTIVE" | "GRACE" | "READ_ONLY";

export type AccessRecord = {
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  trialEndsAt: Date | null;
};

/** The date the paid or trial period is measured against. */
export function periodEndOf(record: AccessRecord) {
  return record.status === "TRIAL"
    ? (record.trialEndsAt ?? record.currentPeriodEnd)
    : record.currentPeriodEnd;
}

/**
 * Derives the access level from dates rather than the stored status, which is
 * only refreshed when the lifecycle job runs.
 */
export function accessLevel(
  record: AccessRecord,
  now = new Date(),
): AccessLevel {
  if (record.status === "EXPIRED") return "READ_ONLY";

  const end = periodEndOf(record);
  if (end.getTime() > now.getTime()) return "ACTIVE";
  // A cancellation that has come into effect gets no grace period.
  if (record.status === "CANCELLED") return "READ_ONLY";
  if (end.getTime() + GRACE_DAYS * DAY > now.getTime()) return "GRACE";
  return "READ_ONLY";
}
