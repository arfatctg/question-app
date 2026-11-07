import type { SubscriptionStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { sendMail, sendSms } from "@/lib/mailer";
import { GRACE_DAYS } from "@/lib/subscription-access";
import { formatDate } from "@/lib/subscription-status";

/** Reminder checkpoints, in days before the period ends. */
export const REMINDER_DAYS = [30, 7, 1] as const;

const DAY = 24 * 60 * 60 * 1000;
const LAPSABLE: SubscriptionStatus[] = ["TRIAL", "ACTIVE", "PAST_DUE"];

export type SubscriptionJobResult = {
  ranAt: string;
  expired: number;
  remindersSent: number;
  remindersSkipped: number;
  failures: number;
};

type JobSubscription = {
  id: string;
  institutionId: string;
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date;
  plan: { name: string };
  institution: { name: string; email: string | null; phone: string | null };
};

function periodEnd(sub: JobSubscription) {
  return sub.status === "TRIAL"
    ? (sub.trialEndsAt ?? sub.currentPeriodEnd)
    : sub.currentPeriodEnd;
}

function dayStamp(date: Date) {
  return date.toISOString().slice(0, 10);
}

async function expire(sub: JobSubscription, end: Date) {
  const claimed = await db.subscription.updateMany({
    where: { id: sub.id, status: { in: LAPSABLE } },
    data: { status: "EXPIRED" },
  });
  if (claimed.count === 0) return false;

  await db.institution.update({
    where: { id: sub.institutionId },
    data: { subscriptionEndsAt: end },
  });
  await db.auditLog.create({
    data: {
      action: "subscription.expired",
      entityType: "Subscription",
      entityId: sub.id,
      institutionId: sub.institutionId,
      metadata: {
        plan: sub.plan.name,
        periodEnd: end.toISOString(),
        graceDays: GRACE_DAYS,
      },
    },
  });
  return true;
}

async function remind(
  sub: JobSubscription,
  threshold: number,
  daysLeft: number,
  end: Date,
): Promise<"sent" | "skipped" | "failed"> {
  const planName = sub.plan.name;
  const period = sub.status === "TRIAL" ? "trial" : "plan";
  const when =
    daysLeft <= 0
      ? "today"
      : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`;

  const key = `subscription.reminder.${threshold}d.${sub.id}.${dayStamp(end)}`;
  const emailKey = `${key}.email`;
  const smsKey = `${key}.sms`;

  const channels: { template: string; channel: "EMAIL" | "SMS" }[] = [];
  if (sub.institution.email) channels.push({ template: emailKey, channel: "EMAIL" });
  if (sub.institution.phone) channels.push({ template: smsKey, channel: "SMS" });
  if (channels.length === 0) return "skipped";

  // A delivered or queued (SMTP unset, log-only) reminder suppresses a repeat;
  // only FAILED sends are retried on the next run.
  const already = await db.messageLog.findMany({
    where: {
      institutionId: sub.institutionId,
      template: { in: channels.map((channel) => channel.template) },
      status: { in: ["SENT", "QUEUED"] },
    },
    select: { template: true },
  });
  const sentTemplates = new Set(already.map((row) => row.template));

  let sent = 0;
  let failed = 0;
  for (const channel of channels) {
    if (sentTemplates.has(channel.template)) continue;

    let delivered = false;
    if (channel.channel === "EMAIL" && sub.institution.email) {
      delivered = (
        await sendMail({
          to: sub.institution.email,
          subject: `${sub.institution.name}: ${planName} ${period} ends ${when}`,
          text: [
            `The ${planName} ${period} for ${sub.institution.name} ends on ${formatDate(end)} (${when}).`,
            "",
            `After that date the workspace keeps write access for ${GRACE_DAYS} more days, then becomes read-only. Existing papers can still be viewed, printed and exported until the plan is renewed.`,
            "",
            "Contact the platform team to renew or change plan.",
          ].join("\n"),
          institutionId: sub.institutionId,
          template: channel.template,
        })
      ).delivered;
    } else if (channel.channel === "SMS" && sub.institution.phone) {
      await sendSms({
        to: sub.institution.phone,
        text: `${planName} ${period} for ${sub.institution.name} ends ${when} (${formatDate(end)}). ${GRACE_DAYS}-day grace, then read-only. Renew with the platform team.`,
        institutionId: sub.institutionId,
        template: channel.template,
      });
      delivered = true;
    }

    if (delivered) sent += 1;
    else failed += 1;
  }

  if (sent > 0) return "sent";
  return failed > 0 ? "failed" : "skipped";
}

/**
 * Nightly lifecycle pass: lapses subscriptions that finished their grace
 * period, and sends renewal reminders at 30, 7 and 1 days before the period
 * ends. Idempotent — every send is keyed in message_logs.template so a second
 * run the same day sends nothing.
 */
async function runSubscriptionJobsInner(
  now: Date,
): Promise<SubscriptionJobResult> {
  const result: SubscriptionJobResult = {
    ranAt: now.toISOString(),
    expired: 0,
    remindersSent: 0,
    remindersSkipped: 0,
    failures: 0,
  };

  // No lower bound: a missed run must still lapse periods that are already
  // past their grace window, not just those that ended in the last week.
  const horizonEnd = new Date(now.getTime() + 30 * DAY);

  const subscriptions: JobSubscription[] = await db.subscription.findMany({
    where: {
      status: { in: LAPSABLE },
      institution: { deletedAt: null },
      OR: [
        { trialEndsAt: { lte: horizonEnd } },
        { currentPeriodEnd: { lte: horizonEnd } },
      ],
    },
    orderBy: { currentPeriodEnd: "asc" },
    select: {
      id: true,
      institutionId: true,
      status: true,
      trialEndsAt: true,
      currentPeriodEnd: true,
      plan: { select: { name: true } },
      institution: { select: { name: true, email: true, phone: true } },
    },
  });

  for (const sub of subscriptions) {
    const end = periodEnd(sub);
    const graceEndsAt = end.getTime() + GRACE_DAYS * DAY;

    try {
      if (graceEndsAt <= now.getTime()) {
        if (await expire(sub, end)) result.expired += 1;
        continue;
      }

      if (end.getTime() <= now.getTime()) continue;

      const daysLeft = Math.ceil((end.getTime() - now.getTime()) / DAY);
      const threshold = REMINDER_DAYS.find((value) => daysLeft <= value);
      if (!threshold) continue;

      const outcome = await remind(sub, threshold, daysLeft, end);
      if (outcome === "sent") result.remindersSent += 1;
      else if (outcome === "failed") result.failures += 1;
      else result.remindersSkipped += 1;
    } catch (error) {
      result.failures += 1;
      logger.error("subscription.jobs.failed", error, {
        subscriptionId: sub.id,
        institutionId: sub.institutionId,
      });
    }
  }

  logger.info("subscription.jobs.ran", result);
  return result;
}

/** Records every pass in job_runs so /api/health can spot a stalled cron. */
export async function runSubscriptionJobs(
  now = new Date(),
): Promise<SubscriptionJobResult> {
  const run = await db.jobRun.create({
    data: { job: "subscriptions", status: "running" },
  });

  try {
    const result = await runSubscriptionJobsInner(now);
    await db.jobRun.update({
      where: { id: run.id },
      data: {
        status: "ok",
        finishedAt: new Date(),
        detail: JSON.stringify(result),
      },
    });
    return result;
  } catch (error) {
    await db.jobRun
      .update({
        where: { id: run.id },
        data: {
          status: "failed",
          finishedAt: new Date(),
          detail: error instanceof Error ? error.message : String(error),
        },
      })
      .catch(() => {});
    throw error;
  }
}
