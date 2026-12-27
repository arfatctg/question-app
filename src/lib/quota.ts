import { db } from "@/lib/db";
import { loadGenerationGrant } from "@/lib/ai/generation-grant";
import { getBooksEnabled } from "@/lib/platform-settings";
import {
  classGroupForLevel,
  CLASS_GROUP_LABEL,
  parseEntitlements,
  type ClassGroupKey,
  type SubscriptionEntitlements,
} from "@/lib/plan-pricing";
import { loadPlanPricingConfig } from "@/lib/plan-pricing-server";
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
  entitlements: SubscriptionEntitlements | null;
  bonusPapers: number;
  bonusScans: number;
  periodStart: Date | null;
  periodEnd: Date | null;
  paperCredits: number;
};

/** The newest plan for one institution, or null once every row has expired. */
export async function loadPlanLimits(
  institutionId: string,
): Promise<PlanLimits | null> {
  const [subscription, institution] = await Promise.all([
    db.subscription.findFirst({
      where: {
        institutionId,
        status: { not: "EXPIRED" },
      },
      orderBy: [{ createdAt: "desc" }],
      select: {
        startedAt: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        entitlements: true,
        plan: {
          select: {
            maxQuestions: true,
            maxPapers: true,
            maxStaff: true,
            features: true,
          },
        },
      },
    }),
    db.institution.findUnique({
      where: { id: institutionId },
      select: { paperCredits: true },
    }),
  ]);
  if (!subscription) return null;

  const entitlements = parseEntitlements(subscription.entitlements);
  const rawEntObj =
    subscription.entitlements &&
    typeof subscription.entitlements === "object" &&
    !Array.isArray(subscription.entitlements)
      ? (subscription.entitlements as Record<string, unknown>)
      : {};
  const bonusPapers =
    entitlements?.bonusPapers ??
    (typeof rawEntObj.bonusPapers === "number" && rawEntObj.bonusPapers > 0
      ? Math.floor(rawEntObj.bonusPapers)
      : 0);
  const bonusScans =
    entitlements?.bonusScans ??
    (typeof rawEntObj.bonusScans === "number" && rawEntObj.bonusScans > 0
      ? Math.floor(rawEntObj.bonusScans)
      : 0);
  return {
    maxQuestions: entitlements ? null : (subscription.plan.maxQuestions ?? null),
    maxPapers:
      subscription.plan.maxPapers != null
        ? subscription.plan.maxPapers + bonusPapers
        : null,
    maxStaff: subscription.plan.maxStaff ?? null,
    features: (subscription.plan.features ?? {}) as Record<string, unknown>,
    entitlements,
    bonusPapers,
    bonusScans,
    periodStart: subscription.currentPeriodStart ?? subscription.startedAt,
    periodEnd: subscription.currentPeriodEnd,
    paperCredits: institution?.paperCredits ?? 0,
  };
}

export type QuotaScope = {
  classId?: string;
  subjectId?: string;
  classGroup?: ClassGroupKey;
};

function levelWhereForGroup(group: ClassGroupKey) {
  if (group === "PLAY_5") return { lte: 5 };
  if (group === "SIX_10") return { gte: 6, lte: 10 };
  return { gte: 11 };
}

async function resolveScopeGroup(scope?: QuotaScope): Promise<ClassGroupKey | null> {
  if (!scope) return null;
  if (scope.classGroup) return scope.classGroup;
  if (!scope.classId) return null;
  const cls = await db.class.findUnique({
    where: { id: scope.classId },
    select: { level: true },
  });
  return cls ? classGroupForLevel(cls.level) : null;
}

function isCustomCovered(
  entitlements: SubscriptionEntitlements,
  scope?: QuotaScope,
): boolean {
  if (!scope?.classId) {
    return (
      (entitlements.allowedClassIds?.length ?? 0) > 0 ||
      (entitlements.allowedSubjects?.length ?? 0) > 0
    );
  }
  if (entitlements.allowedClassIds?.includes(scope.classId)) return true;
  if (
    scope.subjectId &&
    entitlements.allowedSubjects?.some(
      (s) => s.classId === scope.classId && s.subjectId === scope.subjectId,
    )
  ) {
    return true;
  }
  return false;
}

export async function quotaLimit(
  institutionId: string,
  key: QuotaKey,
  scope?: QuotaScope,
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

  if (key === QUOTA.extraction && plan.entitlements) {
    const ent = plan.entitlements;
    if (ent.aiScanEnabled === false) return 0;
    if (ent.mode === "CUSTOM") {
      if (!isCustomCovered(ent, scope)) return 0;
      if (ent.trialScanLimit === undefined || ent.trialScanLimit === null) {
        return null;
      }
      return ent.trialScanLimit + plan.bonusScans;
    }
    if (ent.trialScanLimit !== undefined) {
      const group = await resolveScopeGroup(scope);
      const groups = ent.classGroups ?? [];
      if (group && !groups.includes(group)) return 0;
      if (ent.trialScanLimit === null) return null;
      return ent.trialScanLimit + plan.bonusScans;
    }
    const group = await resolveScopeGroup(scope);
    const groups = ent.classGroups ?? [];
    if (group) {
      if (!groups.includes(group)) return 0;
      const custom = ent.customLimits?.[group]?.scans;
      const base =
        custom !== undefined
          ? custom
          : (await loadPlanPricingConfig()).tiers[ent.tier ?? "STANDARD"]
              .limits[group].scans;
      return base === null ? null : base + plan.bonusScans;
    }
    // No specific class/group provided (e.g. summary view): pick first included group
    if (groups.length === 0) return 0;
    const config = await loadPlanPricingConfig();
    const tier = ent.tier ?? "STANDARD";
    let sum = 0;
    for (const g of groups) {
      const lim =
        ent.customLimits?.[g]?.scans !== undefined
          ? ent.customLimits[g]!.scans
          : config.tiers[tier].limits[g].scans;
      if (lim === null) return null;
      sum += lim;
    }
    return sum + plan.bonusScans;
  }

  const baseFeature = featureLimit(plan.features, QUOTA_FEATURE[key]);
  if (key === QUOTA.extraction && baseFeature !== null) {
    return baseFeature + plan.bonusScans;
  }
  return baseFeature;
}

export type QuotaState = {
  key: QuotaKey;
  label: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  periodEnd: Date;
};

async function resolveQuotaWindowAndKey(
  institutionId: string,
  key: QuotaKey,
  now: Date,
  scope?: QuotaScope,
): Promise<{
  periodStart: Date;
  periodEnd: Date;
  counterKey: string;
  yearly: boolean;
}> {
  if (key === QUOTA.extraction) {
    const plan = await loadPlanLimits(institutionId);
    if (plan?.entitlements && plan.periodStart && plan.periodEnd) {
      const group = await resolveScopeGroup(scope);
      return {
        periodStart: plan.periodStart,
        periodEnd: plan.periodEnd,
        counterKey: group ? `${key}:${group}` : key,
        yearly: true,
      };
    }
  }
  const { periodStart, periodEnd } = quotaWindow(now);
  return { periodStart, periodEnd, counterKey: key, yearly: false };
}

export async function readQuota(
  institutionId: string,
  key: QuotaKey,
  now: Date = new Date(),
  scope?: QuotaScope,
): Promise<QuotaState> {
  const { periodStart, periodEnd, counterKey } =
    await resolveQuotaWindowAndKey(institutionId, key, now, scope);
  const [limit, counter] = await Promise.all([
    quotaLimit(institutionId, key, scope),
    db.usageCounter.findUnique({
      where: {
        institutionId_key_periodStart: {
          institutionId,
          key: counterKey,
          periodStart,
        },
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
  scope?: QuotaScope,
): Promise<QuotaConsumeResult> {
  const { periodStart, periodEnd, counterKey, yearly } =
    await resolveQuotaWindowAndKey(institutionId, key, now, scope);
  const limit = await quotaLimit(institutionId, key, scope);

  const existing = await db.usageCounter.findUnique({
    where: {
      institutionId_key_periodStart: {
        institutionId,
        key: counterKey,
        periodStart,
      },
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
      error: yearly
        ? `${QUOTA_LABEL[key]} limit reached for this year (${used} of ${limit}).`
        : `${QUOTA_LABEL[key]} limit reached for this month (${used} of ${limit}). It resets on the 1st.`,
      used,
      limit,
    };
  }

  const counter = await db.usageCounter.upsert({
    where: {
      institutionId_key_periodStart: {
        institutionId,
        key: counterKey,
        periodStart,
      },
    },
    create: {
      institutionId,
      key: counterKey,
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
  scope?: QuotaScope,
) {
  const { periodStart, counterKey } = await resolveQuotaWindowAndKey(
    institutionId,
    key,
    now,
    scope,
  );
  await db.usageCounter.updateMany({
    where: {
      institutionId,
      key: counterKey,
      periodStart,
      used: { gte: amount },
    },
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

export type PaperCapacityResult = CapacityResult & {
  usesCredit?: boolean;
};

/** Checks the plan's paper allowance (or pay-per-paper credits) before creating another paper. */
export async function paperCapacity(
  institutionId: string,
  additional = 1,
  scope?: QuotaScope,
): Promise<PaperCapacityResult> {
  const [access, plan, inst] = await Promise.all([
    getSubscriptionAccess(institutionId),
    loadPlanLimits(institutionId),
    db.institution.findUnique({
      where: { id: institutionId },
      select: { paperCredits: true },
    }),
  ]);
  const paperCredits = inst?.paperCredits ?? 0;

  if (access.readOnly || !plan) {
    if (paperCredits >= additional) {
      return { ok: true, used: 0, limit: null, usesCredit: true };
    }
    if (access.readOnly && access.status !== "NONE") {
      return { ok: false, error: readOnlyMessage(access), used: 0, limit: 0 };
    }
    return {
      ok: false,
      error:
        "No active subscription was found for this institution. Subscribe to a plan or purchase pay-per-paper credits.",
      used: 0,
      limit: 0,
    };
  }

  const ent = plan.entitlements;
  if (!ent) {
    const legacy = await capacity(institutionId, "papers", additional);
    if (!legacy.ok && paperCredits >= additional) {
      return { ok: true, used: legacy.used, limit: legacy.limit, usesCredit: true };
    }
    return legacy;
  }

  if (ent.mode === "CUSTOM") {
    if (!isCustomCovered(ent, scope)) {
      if (paperCredits >= additional) {
        return { ok: true, used: 0, limit: null, usesCredit: true };
      }
      return {
        ok: false,
        error:
          "Your custom plan does not include this class or subject. Upgrade your plan or use a pay-per-paper credit.",
        used: 0,
        limit: 0,
      };
    }
    if (ent.trialPaperLimit !== undefined && ent.trialPaperLimit !== null) {
      const effectiveLimit = ent.trialPaperLimit + plan.bonusPapers;
      const used = await db.paper.count({
        where: {
          institutionId,
          deletedAt: null,
          ...(plan.periodStart && plan.periodEnd
            ? { createdAt: { gte: plan.periodStart, lt: plan.periodEnd } }
            : {}),
        },
      });
      if (used + additional > effectiveLimit) {
        if (paperCredits >= additional) {
          return { ok: true, used, limit: effectiveLimit, usesCredit: true };
        }
        return {
          ok: false,
          error: `Your trial includes up to ${effectiveLimit} question papers and ${used} are used. Upgrade your plan to create more.`,
          used,
          limit: effectiveLimit,
        };
      }
      return { ok: true, used, limit: effectiveLimit };
    }
    return { ok: true, used: 0, limit: null };
  }

  if (ent.trialPaperLimit !== undefined && ent.trialPaperLimit !== null) {
    const group = await resolveScopeGroup(scope);
    const groups = ent.classGroups ?? [];
    if (group && !groups.includes(group)) {
      if (paperCredits >= additional) {
        return { ok: true, used: 0, limit: null, usesCredit: true };
      }
      return {
        ok: false,
        error: `Your trial does not include ${CLASS_GROUP_LABEL[group]}. Upgrade your plan or use a pay-per-paper credit.`,
        used: 0,
        limit: 0,
      };
    }
    const effectiveLimit = ent.trialPaperLimit + plan.bonusPapers;
    const used = await db.paper.count({
      where: {
        institutionId,
        deletedAt: null,
        ...(plan.periodStart && plan.periodEnd
          ? { createdAt: { gte: plan.periodStart, lt: plan.periodEnd } }
          : {}),
      },
    });
    if (used + additional > effectiveLimit) {
      if (paperCredits >= additional) {
        return { ok: true, used, limit: effectiveLimit, usesCredit: true };
      }
      return {
        ok: false,
        error: `Your trial includes up to ${effectiveLimit} question papers and ${used} are used. Upgrade your plan to create more.`,
        used,
        limit: effectiveLimit,
      };
    }
    return { ok: true, used, limit: effectiveLimit };
  }

  const group = await resolveScopeGroup(scope);
  const groups = ent.classGroups ?? [];
  if (group) {
    if (!groups.includes(group)) {
      if (paperCredits >= additional) {
        return { ok: true, used: 0, limit: null, usesCredit: true };
      }
      return {
        ok: false,
        error: `Your plan does not include ${CLASS_GROUP_LABEL[group]}. Upgrade your plan or use a pay-per-paper credit.`,
        used: 0,
        limit: 0,
      };
    }

    const customLim = ent.customLimits?.[group]?.papers;
    const baseLimit =
      customLim !== undefined
        ? customLim
        : (await loadPlanPricingConfig()).tiers[ent.tier ?? "STANDARD"].limits[
            group
          ].papers;
    const limit = baseLimit === null ? null : baseLimit + plan.bonusPapers;

    const used = await db.paper.count({
      where: {
        institutionId,
        deletedAt: null,
        ...(plan.periodStart && plan.periodEnd
          ? { createdAt: { gte: plan.periodStart, lt: plan.periodEnd } }
          : {}),
        class: { level: levelWhereForGroup(group) },
      },
    });

    if (limit !== null && used + additional > limit) {
      if (paperCredits >= additional) {
        return { ok: true, used, limit, usesCredit: true };
      }
      return {
        ok: false,
        error: `Your plan includes ${limit} question papers for ${CLASS_GROUP_LABEL[group]} this year and ${used} are used.`,
        used,
        limit,
      };
    }
    return { ok: true, used, limit };
  }

  return { ok: true, used: 0, limit: null };
}

export async function consumePaperCredit(
  institutionId: string,
  amount = 1,
): Promise<boolean> {
  const res = await db.institution.updateMany({
    where: { id: institutionId, paperCredits: { gte: amount } },
    data: { paperCredits: { decrement: amount } },
  });
  return res.count > 0;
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
