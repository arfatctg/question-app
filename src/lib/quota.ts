import { db } from "@/lib/db";
import { loadGenerationGrant } from "@/lib/ai/generation-grant";
import { getBooksEnabled } from "@/lib/platform-settings";
import {
  getSubscriptionAccess,
  readOnlyMessage,
} from "@/lib/subscription-access";

export const QUOTA = {
  extraction: "ai.extraction",
  voice: "ai.voice",
  generationCurriculum: "ai.generation.curriculum",
  generationBooks: "ai.generation.books",
  generationRun: "ai.generation.run",
} as const;

export type QuotaKey = (typeof QUOTA)[keyof typeof QUOTA];

const QUOTA_FEATURE: Record<QuotaKey, string> = {
  [QUOTA.extraction]: "aiScansPerMonth",
  [QUOTA.voice]: "aiVoicePerMonth",
  [QUOTA.generationCurriculum]: "aiGenerationPerMonth",
  [QUOTA.generationBooks]: "aiGenerationPerMonth",
  [QUOTA.generationRun]: "aiGenerationRunsPerMonth",
};

const QUOTA_LABEL: Record<QuotaKey, string> = {
  [QUOTA.extraction]: "AI scan",
  [QUOTA.voice]: "Voice transcription",
  [QUOTA.generationCurriculum]: "AI curriculum question",
  [QUOTA.generationBooks]: "AI textbook question",
  [QUOTA.generationRun]: "AI generation run",
};

const GENERATION_KEYS: QuotaKey[] = [
  QUOTA.generationCurriculum,
  QUOTA.generationBooks,
  QUOTA.generationRun,
];

export type QuotaWindow = { periodStart: Date; periodEnd: Date };

export function quotaWindow(now: Date = new Date()): QuotaWindow {
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const periodEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  return { periodStart, periodEnd };
}

/**
 * Reads a monthly limit from a plan's `features` JSON. A missing or
 * non-numeric value means the feature is not capped by the plan.
 */
export function featureLimit(features: unknown, featureKey: string): number | null {
  if (!features || typeof features !== "object") return null;
  const value = (features as Record<string, unknown>)[featureKey];
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return Number.parseInt(value, 10);
  }
  return null;
}

export type PlanLimits = {
  maxQuestions: number | null;
  maxPapers: number | null;
  maxStaff: number | null;
  features: Record<string, unknown>;
};

/** The newest plan for one institution, or null once every row has expired. */
export async function loadPlanLimits(
  institutionId: string,
): Promise<PlanLimits | null> {
  const subscription = await db.subscription.findFirst({
    where: {
      institutionId,
      status: { not: "EXPIRED" },
    },
    orderBy: [{ createdAt: "desc" }],
    select: {
      plan: {
        select: {
          maxQuestions: true,
          maxPapers: true,
          maxStaff: true,
          features: true,
        },
      },
    },
  });
  if (!subscription) return null;

  return {
    maxQuestions: subscription.plan.maxQuestions ?? null,
    maxPapers: subscription.plan.maxPapers ?? null,
    maxStaff: subscription.plan.maxStaff ?? null,
    features: (subscription.plan.features ?? {}) as Record<string, unknown>,
  };
}

export async function quotaLimit(
  institutionId: string,
  key: QuotaKey,
): Promise<number | null> {
  // A generation grant is the only thing that meters AI generation: it applies
  // even without a plan, and no grant leaves the platform's own spending uncapped.
  if (GENERATION_KEYS.includes(key)) {
    const grant = await loadGenerationGrant(institutionId);
    if (!grant) return null;
    if (!grant.enabled) return 0;
    if (key === QUOTA.generationRun) return grant.runsLimit;
    if (key === QUOTA.generationCurriculum) {
      return grant.curriculumEnabled ? grant.curriculumQuestionsLimit : 0;
    }
    if (!grant.booksEnabled || !(await getBooksEnabled())) return 0;
    return grant.booksQuestionsLimit;
  }

  const plan = await loadPlanLimits(institutionId);
  if (!plan) return 0;
  return featureLimit(plan.features, QUOTA_FEATURE[key]);
}

export type QuotaState = {
  key: QuotaKey;
  label: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  periodEnd: Date;
};

export async function readQuota(
  institutionId: string,
  key: QuotaKey,
  now: Date = new Date(),
): Promise<QuotaState> {
  const { periodStart, periodEnd } = quotaWindow(now);
  const [limit, counter] = await Promise.all([
    quotaLimit(institutionId, key),
    db.usageCounter.findUnique({
      where: {
        institutionId_key_periodStart: { institutionId, key, periodStart },
      },
      select: { used: true },
    }),
  ]);

  const used = counter?.used ?? 0;
  return {
    key,
    label: QUOTA_LABEL[key],
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - used),
    periodEnd,
  };
}

export type QuotaConsumeResult =
  | { ok: true; used: number; limit: number | null }
  | { ok: false; error: string; used: number; limit: number | null };

/**
 * Counts one use of a metered feature. No active subscription means no
 * allowance at all; a plan that simply omits the feature key is uncapped.
 */
export async function consumeQuota(
  institutionId: string,
  key: QuotaKey,
  amount = 1,
  now: Date = new Date(),
): Promise<QuotaConsumeResult> {
  const { periodStart, periodEnd } = quotaWindow(now);
  const limit = await quotaLimit(institutionId, key);

  const existing = await db.usageCounter.findUnique({
    where: {
      institutionId_key_periodStart: { institutionId, key, periodStart },
    },
    select: { used: true },
  });
  const used = existing?.used ?? 0;

  if (limit === 0) {
    return {
      ok: false,
      error: `Your plan does not include ${QUOTA_LABEL[key].toLowerCase()}. Contact the platform team to add it.`,
      used,
      limit,
    };
  }
  if (limit !== null && used + amount > limit) {
    return {
      ok: false,
      error: `${QUOTA_LABEL[key]} limit reached for this month (${used} of ${limit}). It resets on the 1st.`,
      used,
      limit,
    };
  }

  const counter = await db.usageCounter.upsert({
    where: {
      institutionId_key_periodStart: { institutionId, key, periodStart },
    },
    create: {
      institutionId,
      key,
      periodStart,
      periodEnd,
      used: amount,
      limit,
    },
    update: {
      used: { increment: amount },
      periodEnd,
      limit,
    },
    select: { used: true },
  });

  return { ok: true, used: counter.used, limit };
}

/** Gives back a metered use when the provider call never produced a result. */
export async function releaseQuota(
  institutionId: string,
  key: QuotaKey,
  amount = 1,
  now: Date = new Date(),
) {
  const { periodStart } = quotaWindow(now);
  await db.usageCounter.updateMany({
    where: { institutionId, key, periodStart, used: { gte: amount } },
    data: { used: { decrement: amount } },
  });
}

export type CapacityResult =
  | { ok: true; used: number; limit: number | null }
  | { ok: false; error: string; used: number; limit: number | null };

type CapacityKind = "questions" | "papers" | "staff";

const CAPACITY_UNIT: Record<CapacityKind, string> = {
  questions: "questions",
  papers: "papers",
  staff: "staff accounts",
};

function planCapacity(plan: PlanLimits, kind: CapacityKind): number | null {
  if (kind === "questions") return plan.maxQuestions;
  if (kind === "papers") return plan.maxPapers;
  return plan.maxStaff;
}

async function usedCapacity(
  institutionId: string,
  kind: CapacityKind,
  includePendingInvites: boolean,
): Promise<number> {
  if (kind === "questions") {
    return db.question.count({ where: { institutionId, deletedAt: null } });
  }
  if (kind === "papers") {
    return db.paper.count({ where: { institutionId, deletedAt: null } });
  }

  const [members, pending] = await Promise.all([
    db.membership.count({ where: { institutionId, status: "ACTIVE" } }),
    includePendingInvites
      ? db.invitation.count({
          where: {
            institutionId,
            acceptedAt: null,
            expiresAt: { gt: new Date() },
          },
        })
      : Promise.resolve(0),
  ]);
  return members + pending;
}

async function capacity(
  institutionId: string,
  kind: CapacityKind,
  additional: number,
  includePendingInvites = false,
): Promise<CapacityResult> {
  const [access, plan, used] = await Promise.all([
    getSubscriptionAccess(institutionId),
    loadPlanLimits(institutionId),
    usedCapacity(institutionId, kind, includePendingInvites),
  ]);

  const limit = plan ? planCapacity(plan, kind) : 0;

  if (access.readOnly) {
    return { ok: false, error: readOnlyMessage(access), used, limit };
  }
  if (!plan) {
    return {
      ok: false,
      error: "No active subscription was found for this institution.",
      used,
      limit: 0,
    };
  }
  if (limit !== null && used + additional > limit) {
    const unit = CAPACITY_UNIT[kind];
    if (kind === "staff") {
      return {
        ok: false,
        error: `Your plan includes ${limit} staff accounts and ${used} are in use. Revoke an invitation or ask the platform team for more seats.`,
        used,
        limit,
      };
    }
    return {
      ok: false,
      error: `Your plan includes ${limit} ${unit} and ${used} are in use. Archive some, or ask the platform team for more room.`,
      used,
      limit,
    };
  }

  return { ok: true, used, limit };
}

/** Checks the plan's total question allowance before writing new rows. */
export async function questionCapacity(
  institutionId: string,
  additional = 1,
): Promise<CapacityResult> {
  return capacity(institutionId, "questions", additional);
}

/** Checks the plan's paper allowance before creating another paper. */
export async function paperCapacity(
  institutionId: string,
  additional = 1,
): Promise<CapacityResult> {
  return capacity(institutionId, "papers", additional);
}

/**
 * Checks the plan's seat count. Invitations count towards the people already
 * invited unless `includePendingInvites` is false (used when accepting).
 */
export async function staffCapacity(
  institutionId: string,
  additional = 1,
  includePendingInvites = false,
): Promise<CapacityResult> {
  return capacity(institutionId, "staff", additional, includePendingInvites);
}
