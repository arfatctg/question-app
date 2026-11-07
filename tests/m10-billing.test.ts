import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as piprapayWebhook } from "@/app/api/payments/piprapay/webhook/route";
import { db } from "@/lib/db";
import {
  matchesPiprapaySignature,
  piprapayProvider,
  signPiprapayWebhook,
} from "@/lib/payments/piprapay";
import {
  featureLimit,
  paperCapacity,
  questionCapacity,
  quotaWindow,
  staffCapacity,
} from "@/lib/quota";
import { runSubscriptionJobs } from "@/lib/subscription-jobs";
import {
  accessLevel,
  DAY,
  GRACE_DAYS,
  periodEndOf,
} from "@/lib/subscription-state";
import {
  subscriptionNotice,
  type SubscriptionSummary,
} from "@/lib/subscription-status";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const NOW = new Date("2026-06-15T08:00:00.000Z");
// Far enough in the past that no fixture from the dev database falls inside
// the job's 30-day horizon, so the run only touches this file's rows.
const JOB_NOW = new Date("2020-01-15T00:00:00.000Z");

const state: {
  planId: string;
  limitedPlanId: string;
  schoolAId: string;
  schoolBId: string;
  schoolCId: string;
  schoolDId: string;
  subscriptionAId: string;
  subscriptionCId: string;
  subscriptionDId: string;
  userId: string;
  invoiceAId: string;
  paymentAId: string;
  questionAId: string;
} = {} as never;

function summary(
  overrides: Partial<SubscriptionSummary> = {},
): SubscriptionSummary {
  return {
    id: "sub-summary",
    status: "ACTIVE",
    planName: "Yearly",
    planCode: "YEARLY",
    priceBdt: 5000,
    durationDays: 365,
    currentPeriodEnd: new Date(NOW.getTime() + 30 * DAY),
    trialEndsAt: null,
    cancelAtPeriodEnd: false,
    maxQuestions: null,
    maxPapers: null,
    maxStaff: null,
    questionCount: 0,
    paperCount: 0,
    staffCount: 0,
    ...overrides,
  };
}

beforeAll(async () => {
  const taxonomy = await db.classSubject.findFirstOrThrow({
    select: { id: true, classId: true, subjectId: true },
  });

  const [plan, limitedPlan] = await Promise.all([
    db.plan.create({
      data: {
        code: `M10-${suffix}`,
        name: `M10 Yearly ${suffix}`,
        priceBdt: 6000,
      },
    }),
    db.plan.create({
      data: {
        code: `M10-LIMITED-${suffix}`,
        name: `M10 Limited ${suffix}`,
        priceBdt: 1000,
        maxQuestions: 1,
        maxPapers: 0,
        maxStaff: 1,
        features: { aiScansPerMonth: 10, aiVoicePerMonth: "5" },
      },
    }),
  ]);

  const institutions = await Promise.all(
    ["A", "B", "C", "D"].map((letter) =>
      db.institution.create({
        data: {
          name: `M10 School ${letter} ${suffix}`,
          slug: `m10-school-${letter.toLowerCase()}-${suffix}`,
          code: `M10-${letter}-${suffix}`,
          type: "SCHOOL",
          ...(letter === "C"
            ? { email: `m10-billing-${suffix}@test.local` }
            : {}),
        },
      }),
    ),
  );
  const [schoolA, schoolB, schoolC, schoolD] = institutions;

  const activeEnd = new Date(NOW.getTime() + 90 * DAY);
  const [subscriptionA, subscriptionC, subscriptionD] = await Promise.all([
    db.subscription.create({
      data: {
        institutionId: schoolA.id,
        planId: limitedPlan.id,
        status: "ACTIVE",
        currentPeriodStart: new Date(NOW.getTime() - 10 * DAY),
        currentPeriodEnd: activeEnd,
      },
    }),
    db.subscription.create({
      data: {
        institutionId: schoolC.id,
        planId: plan.id,
        status: "ACTIVE",
        currentPeriodStart: new Date(JOB_NOW.getTime() - 359 * DAY),
        currentPeriodEnd: new Date(JOB_NOW.getTime() + 6 * DAY),
      },
    }),
    db.subscription.create({
      data: {
        institutionId: schoolD.id,
        planId: plan.id,
        status: "ACTIVE",
        currentPeriodStart: new Date(JOB_NOW.getTime() - 380 * DAY),
        currentPeriodEnd: new Date(
          JOB_NOW.getTime() - (GRACE_DAYS + 1) * DAY,
        ),
      },
    }),
  ]);

  const user = await db.user.create({
    data: { name: "M10 Owner", email: `m10-owner-${suffix}@test.local` },
  });
  await db.membership.create({
    data: {
      userId: user.id,
      institutionId: schoolA.id,
      title: "Owner",
    },
  });

  const question = await db.question.create({
    data: {
      institutionId: schoolA.id,
      classId: taxonomy.classId,
      subjectId: taxonomy.subjectId,
      classSubjectId: taxonomy.id,
      type: "MCQ",
      payload: { stem: "M10 billing fixture" },
    },
  });

  const invoice = await db.invoice.create({
    data: {
      institutionId: schoolA.id,
      subscriptionId: subscriptionA.id,
      number: `M10-INV-${suffix}`,
      amountBdt: 6000,
      status: "PAID",
      paidAt: NOW,
    },
  });

  const payment = await db.payment.create({
    data: {
      institutionId: schoolA.id,
      subscriptionId: subscriptionA.id,
      invoiceId: invoice.id,
      provider: "PIPRAPAY",
      status: "SUCCEEDED",
      amountBdt: 6000,
      providerRef: `pp-${suffix}`,
      transactionId: `txn-${suffix}`,
      paidAt: NOW,
    },
  });

  Object.assign(state, {
    planId: plan.id,
    limitedPlanId: limitedPlan.id,
    schoolAId: schoolA.id,
    schoolBId: schoolB.id,
    schoolCId: schoolC.id,
    schoolDId: schoolD.id,
    subscriptionAId: subscriptionA.id,
    subscriptionCId: subscriptionC.id,
    subscriptionDId: subscriptionD.id,
    userId: user.id,
    invoiceAId: invoice.id,
    paymentAId: payment.id,
    questionAId: question.id,
  });
});

afterAll(async () => {
  const institutionIds = [
    state.schoolAId,
    state.schoolBId,
    state.schoolCId,
    state.schoolDId,
  ].filter(Boolean);
  const planIds = [state.planId, state.limitedPlanId].filter(Boolean);

  if (institutionIds.length) {
    await db.messageLog.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.auditLog.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.payment.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.invoice.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.subscription.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.question.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.membership.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
  }
  if (state.userId) {
    await db.user.deleteMany({ where: { id: state.userId } });
  }
  if (institutionIds.length) {
    await db.institution.deleteMany({
      where: { id: { in: institutionIds } },
    });
  }
  if (planIds.length) {
    await db.plan.deleteMany({ where: { id: { in: planIds } } });
  }

  await db.$disconnect();
});

describe("subscription access levels", () => {
  it("is ACTIVE inside the paid period", () => {
    expect(
      accessLevel(
        {
          status: "ACTIVE",
          currentPeriodEnd: new Date(NOW.getTime() + DAY),
          trialEndsAt: null,
        },
        NOW,
      ),
    ).toBe("ACTIVE");
  });

  it("keeps write access during the grace window", () => {
    expect(
      accessLevel(
        {
          status: "ACTIVE",
          currentPeriodEnd: new Date(NOW.getTime() - 3 * DAY),
          trialEndsAt: null,
        },
        NOW,
      ),
    ).toBe("GRACE");
  });

  it("turns read-only once the grace window closes", () => {
    expect(
      accessLevel(
        {
          status: "ACTIVE",
          currentPeriodEnd: new Date(NOW.getTime() - GRACE_DAYS * DAY),
          trialEndsAt: null,
        },
        NOW,
      ),
    ).toBe("READ_ONLY");
  });

  it("gives a cancelled plan no grace period", () => {
    expect(
      accessLevel(
        {
          status: "CANCELLED",
          currentPeriodEnd: new Date(NOW.getTime() - DAY),
          trialEndsAt: null,
        },
        NOW,
      ),
    ).toBe("READ_ONLY");
  });

  it("treats an EXPIRED row as read-only even with a future end date", () => {
    expect(
      accessLevel(
        {
          status: "EXPIRED",
          currentPeriodEnd: new Date(NOW.getTime() + 30 * DAY),
          trialEndsAt: null,
        },
        NOW,
      ),
    ).toBe("READ_ONLY");
  });

  it("measures a trial against trialEndsAt", () => {
    const record = {
      status: "TRIAL" as const,
      currentPeriodEnd: new Date(NOW.getTime() + 60 * DAY),
      trialEndsAt: new Date(NOW.getTime() - DAY),
    };
    expect(periodEndOf(record)).toEqual(record.trialEndsAt);
    expect(accessLevel(record, NOW)).toBe("GRACE");
  });
});

describe("subscription notices", () => {
  it("explains the grace window", () => {
    const notice = subscriptionNotice(
      summary({ currentPeriodEnd: new Date(NOW.getTime() - 2 * DAY) }),
      NOW,
    );
    expect(notice?.tone).toBe("warning");
    expect(notice?.title).toContain("Grace period");
  });

  it("explains read-only mode", () => {
    const notice = subscriptionNotice(
      summary({ currentPeriodEnd: new Date(NOW.getTime() - 30 * DAY) }),
      NOW,
    );
    expect(notice?.tone).toBe("danger");
    expect(notice?.title).toBe("Read-only mode");
  });

  it("warns when a trial is about to end", () => {
    const trialEnd = new Date(NOW.getTime() + 5 * DAY);
    const notice = subscriptionNotice(
      summary({ status: "TRIAL", trialEndsAt: trialEnd, currentPeriodEnd: trialEnd }),
      NOW,
    );
    expect(notice?.tone).toBe("warning");
    expect(notice?.title).toBe("Trial ends in 5 days");
  });

  it("stays quiet while a plan has more than a week left", () => {
    expect(subscriptionNotice(summary(), NOW)).toBeNull();
  });

  it("flags a missing subscription", () => {
    expect(subscriptionNotice(null, NOW)?.title).toBe("No active plan");
  });
});

describe("plan limits", () => {
  it("reads numeric and numeric-string limits from plan features", () => {
    expect(featureLimit({ aiScansPerMonth: 10 }, "aiScansPerMonth")).toBe(10);
    expect(featureLimit({ aiVoicePerMonth: "5" }, "aiVoicePerMonth")).toBe(5);
    expect(featureLimit({ aiScansPerMonth: "many" }, "aiScansPerMonth")).toBeNull();
    expect(featureLimit(null, "aiScansPerMonth")).toBeNull();
  });

  it("uses UTC month windows for metered quotas", () => {
    const { periodStart, periodEnd } = quotaWindow(
      new Date("2026-06-15T23:59:00.000Z"),
    );
    expect(periodStart.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(periodEnd.toISOString()).toBe("2026-07-01T00:00:00.000Z");
  });

  it("blocks a question over the plan allowance", async () => {
    const result = await questionCapacity(state.schoolAId);
    expect(result).toMatchObject({ ok: false, used: 1, limit: 1 });
  });

  it("blocks a paper once the plan allows none", async () => {
    const result = await paperCapacity(state.schoolAId);
    expect(result.ok).toBe(false);
    expect(result.limit).toBe(0);
  });

  it("counts active staff against the seat limit", async () => {
    const result = await staffCapacity(state.schoolAId, 1, true);
    expect(result).toMatchObject({ ok: false, used: 1, limit: 1 });
  });

  it("rejects writes for an institution with no plan", async () => {
    const result = await questionCapacity(state.schoolBId);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("no subscription");
  });
});

describe("billing tenant isolation", () => {
  it("cannot resolve another institution's invoice", async () => {
    const foreign = await db.invoice.findFirst({
      where: { id: state.invoiceAId, institutionId: state.schoolBId },
    });
    expect(foreign).toBeNull();

    const own = await db.invoice.findFirst({
      where: { id: state.invoiceAId, institutionId: state.schoolAId },
    });
    expect(own?.id).toBe(state.invoiceAId);
  });

  it("finds a payment by the provider reference stored on it", async () => {
    const payment = await db.payment.findFirst({
      where: { provider: "PIPRAPAY", providerRef: `pp-${suffix}` },
      select: { id: true, institutionId: true },
    });
    expect(payment).toEqual({
      id: state.paymentAId,
      institutionId: state.schoolAId,
    });
  });
});

describe("subscription lifecycle jobs", () => {
  it("expires a lapsed plan after the grace window", async () => {
    await runSubscriptionJobs(JOB_NOW);

    const expired = await db.subscription.findUniqueOrThrow({
      where: { id: state.subscriptionDId },
      select: { status: true },
    });
    expect(expired.status).toBe("EXPIRED");

    const institution = await db.institution.findUniqueOrThrow({
      where: { id: state.schoolDId },
      select: { subscriptionEndsAt: true },
    });
    expect(institution.subscriptionEndsAt).not.toBeNull();

    const audit = await db.auditLog.findFirst({
      where: {
        institutionId: state.schoolDId,
        action: "subscription.expired",
      },
    });
    expect(audit).not.toBeNull();
  });

  it("sends the 7-day reminder once and dedupes the next run", async () => {
    const reminderWhere = {
      institutionId: state.schoolCId,
      template: { startsWith: "subscription.reminder." },
    };
    expect(await db.messageLog.count({ where: reminderWhere })).toBe(1);

    await runSubscriptionJobs(JOB_NOW);
    expect(await db.messageLog.count({ where: reminderWhere })).toBe(1);
  });
});

describe("PipraPay skeleton", () => {
  const rawBody = JSON.stringify({
    pp_id: "pp_test_1",
    status: "completed",
    amount: "6000",
    transaction_id: "txn_test_1",
    metadata: { invoiceId: "inv-1", institutionId: "inst-1" },
  });

  it("signs the raw body deterministically", () => {
    const signature = signPiprapayWebhook(rawBody, "a-long-webhook-secret");
    expect(signature).toBe(
      signPiprapayWebhook(rawBody, "a-long-webhook-secret"),
    );
    expect(matchesPiprapaySignature(rawBody, "a-long-webhook-secret", signature)).toBe(true);
    expect(matchesPiprapaySignature(rawBody, "a-long-webhook-secret", "nope")).toBe(false);
    expect(matchesPiprapaySignature(rawBody, "a-long-webhook-secret", null)).toBe(false);
    expect(matchesPiprapaySignature(rawBody, "another-secret", signature)).toBe(false);
  });

  it("normalises a provider event", () => {
    expect(
      piprapayProvider.parseWebhook({ headers: new Headers(), rawBody }),
    ).toMatchObject({
      providerRef: "pp_test_1",
      status: "SUCCEEDED",
      amountBdt: 6000,
      transactionId: "txn_test_1",
      invoiceId: "inv-1",
      institutionId: "inst-1",
    });
  });

  it("rejects payloads without a payment id or known status", () => {
    expect(() =>
      piprapayProvider.parseWebhook({
        headers: new Headers(),
        rawBody: JSON.stringify({ status: "completed" }),
      }),
    ).toThrow(/payment id/);

    expect(() =>
      piprapayProvider.parseWebhook({
        headers: new Headers(),
        rawBody: JSON.stringify({ pp_id: "pp_1", status: "teleported" }),
      }),
    ).toThrow(/status/);
  });

  it("answers 503 until the provider keys are configured", async () => {
    expect(piprapayProvider.configured()).toBe(false);

    const response = await piprapayWebhook(
      new Request("http://localhost/api/payments/piprapay/webhook", {
        method: "POST",
        body: rawBody,
      }),
    );
    expect(response.status).toBe(503);
  });
});
