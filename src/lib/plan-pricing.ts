export type ClassGroupKey = "PLAY_5" | "SIX_10" | "ELEVEN_12";
export type PlanTierKey = "BASIC" | "STANDARD" | "PREMIUM";

export const CLASS_GROUP_KEYS: ClassGroupKey[] = [
  "PLAY_5",
  "SIX_10",
  "ELEVEN_12",
];

export const PLAN_TIER_KEYS: PlanTierKey[] = ["BASIC", "STANDARD", "PREMIUM"];

export const CLASS_GROUP_LABEL: Record<ClassGroupKey, string> = {
  PLAY_5: "Play–5",
  SIX_10: "6–10",
  ELEVEN_12: "11–12",
};

export const PLAN_TIER_LABEL: Record<PlanTierKey, string> = {
  BASIC: "Basic",
  STANDARD: "Standard",
  PREMIUM: "Premium",
};

export function classGroupForLevel(level: number): ClassGroupKey {
  if (level <= 5) return "PLAY_5";
  if (level <= 10) return "SIX_10";
  return "ELEVEN_12";
}

export interface GroupQuotaLimit {
  papers: number | null; // null = unlimited
  scans: number | null; // null = unlimited
}

export interface TierPricingConfig {
  prices: Record<ClassGroupKey, number>;
  limits: Record<ClassGroupKey, GroupQuotaLimit>;
}

export interface PlanPricingConfig {
  serviceFeeBdt: number;
  resultCardPriceBdt: number;
  attendancePriceBdt: number;
  perSetQuestionPriceBdt: number;
  perSubjectPriceBdt: number;
  perClassPlay5PriceBdt: number;
  perClass6To12PriceBdt: number;
  tiers: Record<PlanTierKey, TierPricingConfig>;
}

export const DEFAULT_PLAN_PRICING_CONFIG: PlanPricingConfig = {
  serviceFeeBdt: 1000,
  resultCardPriceBdt: 3000,
  attendancePriceBdt: 2000,
  perSetQuestionPriceBdt: 25,
  perSubjectPriceBdt: 200,
  perClassPlay5PriceBdt: 500,
  perClass6To12PriceBdt: 1300,
  tiers: {
    BASIC: {
      prices: { PLAY_5: 2500, SIX_10: 3000, ELEVEN_12: 2000 },
      limits: {
        PLAY_5: { papers: 200, scans: 100 },
        SIX_10: { papers: 250, scans: 125 },
        ELEVEN_12: { papers: 100, scans: 50 },
      },
    },
    STANDARD: {
      prices: { PLAY_5: 3500, SIX_10: 4000, ELEVEN_12: 2500 },
      limits: {
        PLAY_5: { papers: 300, scans: 150 },
        SIX_10: { papers: 400, scans: 200 },
        ELEVEN_12: { papers: 200, scans: 100 },
      },
    },
    PREMIUM: {
      prices: { PLAY_5: 5000, SIX_10: 6000, ELEVEN_12: 3500 },
      limits: {
        PLAY_5: { papers: null, scans: null },
        SIX_10: { papers: null, scans: null },
        ELEVEN_12: { papers: null, scans: null },
      },
    },
  },
};

export interface AllowedSubjectPair {
  classId: string;
  subjectId: string;
}

export interface PlanClassScope {
  /** No active subscription (none, expired, cancelled, or lapsed past grace). */
  noActivePlan: boolean;
  /** Active legacy plan with no modular class restriction. */
  allClassesAllowed: boolean;
  /** Present when mode === "BUNDLE". */
  allowedClassGroups: ClassGroupKey[];
  /** Present when mode === "CUSTOM" (full classes). */
  allowedClassIds: string[];
  /** Present when mode === "CUSTOM" (individual subjects). */
  allowedSubjects: AllowedSubjectPair[];
}

export function isClassInPlanScope(
  scope: PlanClassScope,
  cls: { id: string; level?: number | null },
): boolean {
  if (scope.noActivePlan) return false;
  if (scope.allClassesAllowed) return true;
  if (scope.allowedClassGroups.length > 0) {
    if (cls.level == null) return false;
    return scope.allowedClassGroups.includes(classGroupForLevel(cls.level));
  }
  if (scope.allowedClassIds.includes(cls.id)) return true;
  if (scope.allowedSubjects.some((s) => s.classId === cls.id)) return true;
  return false;
}

export function isSubjectPairInPlanScope(
  scope: PlanClassScope,
  cls: { id: string; level?: number | null },
  subjectId: string,
): boolean {
  if (scope.noActivePlan) return false;
  if (scope.allClassesAllowed) return true;
  if (scope.allowedClassGroups.length > 0) {
    if (cls.level == null) return false;
    return scope.allowedClassGroups.includes(classGroupForLevel(cls.level));
  }
  if (scope.allowedClassIds.includes(cls.id)) return true;
  return scope.allowedSubjects.some(
    (s) => s.classId === cls.id && s.subjectId === subjectId,
  );
}

export interface SubscriptionEntitlements {
  mode: "BUNDLE" | "CUSTOM";
  tier?: PlanTierKey;
  classGroups?: ClassGroupKey[];
  allowedClassIds?: string[];
  allowedSubjects?: AllowedSubjectPair[];
  resultCardEnabled: boolean;
  attendanceEnabled?: boolean;
  customLimits?: Partial<Record<ClassGroupKey, GroupQuotaLimit>>;
  /** Optional custom caps (especially for trials): null = unlimited, number = cap. */
  trialPaperLimit?: number | null;
  trialScanLimit?: number | null;
  /** Manually added extra paper/scan limits on top of plan or trial cap. */
  bonusPapers?: number;
  bonusScans?: number;
  /** Module toggles; default to true when omitted so paid plans keep full access. */
  answerSheetEnabled?: boolean;
  autoGenerateEnabled?: boolean;
  aiScanEnabled?: boolean;
}

function numOr(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.round(value);
  }
  return fallback;
}

function nullableLimitOr(
  value: unknown,
  fallback: number | null,
): number | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return fallback;
}

export function parsePlanPricingConfig(raw: unknown): PlanPricingConfig {
  const def = DEFAULT_PLAN_PRICING_CONFIG;
  if (!raw || typeof raw !== "object") return def;
  const obj = raw as Record<string, unknown>;
  const rawTiers =
    obj.tiers && typeof obj.tiers === "object"
      ? (obj.tiers as Record<string, unknown>)
      : {};

  const tiers = {} as Record<PlanTierKey, TierPricingConfig>;
  for (const tierKey of PLAN_TIER_KEYS) {
    const defTier = def.tiers[tierKey];
    const rt =
      rawTiers[tierKey] && typeof rawTiers[tierKey] === "object"
        ? (rawTiers[tierKey] as Record<string, unknown>)
        : {};
    const rawPrices =
      rt.prices && typeof rt.prices === "object"
        ? (rt.prices as Record<string, unknown>)
        : {};
    const rawLimits =
      rt.limits && typeof rt.limits === "object"
        ? (rt.limits as Record<string, unknown>)
        : {};

    const prices = {} as Record<ClassGroupKey, number>;
    const limits = {} as Record<ClassGroupKey, GroupQuotaLimit>;

    for (const groupKey of CLASS_GROUP_KEYS) {
      prices[groupKey] = numOr(rawPrices[groupKey], defTier.prices[groupKey]);
      const rl =
        rawLimits[groupKey] && typeof rawLimits[groupKey] === "object"
          ? (rawLimits[groupKey] as Record<string, unknown>)
          : {};
      limits[groupKey] = {
        papers:
          "papers" in rl
            ? nullableLimitOr(rl.papers, defTier.limits[groupKey].papers)
            : defTier.limits[groupKey].papers,
        scans:
          "scans" in rl
            ? nullableLimitOr(rl.scans, defTier.limits[groupKey].scans)
            : defTier.limits[groupKey].scans,
      };
    }
    tiers[tierKey] = { prices, limits };
  }

  return {
    serviceFeeBdt: numOr(obj.serviceFeeBdt, def.serviceFeeBdt),
    resultCardPriceBdt: numOr(obj.resultCardPriceBdt, def.resultCardPriceBdt),
    attendancePriceBdt: numOr(obj.attendancePriceBdt, def.attendancePriceBdt),
    perSetQuestionPriceBdt: numOr(
      obj.perSetQuestionPriceBdt,
      def.perSetQuestionPriceBdt,
    ),
    perSubjectPriceBdt: numOr(obj.perSubjectPriceBdt, def.perSubjectPriceBdt),
    perClassPlay5PriceBdt: numOr(
      obj.perClassPlay5PriceBdt,
      def.perClassPlay5PriceBdt,
    ),
    perClass6To12PriceBdt: numOr(
      obj.perClass6To12PriceBdt,
      def.perClass6To12PriceBdt,
    ),
    tiers,
  };
}

export function parseEntitlements(
  raw: unknown,
): SubscriptionEntitlements | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.mode !== "BUNDLE" && obj.mode !== "CUSTOM") return null;

  const resultCardEnabled = Boolean(obj.resultCardEnabled);
  const attendanceEnabled = Boolean(obj.attendanceEnabled);
  const trialPaperLimit =
    "trialPaperLimit" in obj ? nullableLimitOr(obj.trialPaperLimit, null) : undefined;
  const trialScanLimit =
    "trialScanLimit" in obj ? nullableLimitOr(obj.trialScanLimit, null) : undefined;
  const bonusPapers =
    typeof obj.bonusPapers === "number" &&
    Number.isFinite(obj.bonusPapers) &&
    obj.bonusPapers > 0
      ? Math.floor(obj.bonusPapers)
      : undefined;
  const bonusScans =
    typeof obj.bonusScans === "number" &&
    Number.isFinite(obj.bonusScans) &&
    obj.bonusScans > 0
      ? Math.floor(obj.bonusScans)
      : undefined;
  const answerSheetEnabled =
    typeof obj.answerSheetEnabled === "boolean" ? obj.answerSheetEnabled : undefined;
  const autoGenerateEnabled =
    typeof obj.autoGenerateEnabled === "boolean" ? obj.autoGenerateEnabled : undefined;
  const aiScanEnabled =
    typeof obj.aiScanEnabled === "boolean" ? obj.aiScanEnabled : undefined;
  const featureExtras = {
    ...(trialPaperLimit !== undefined ? { trialPaperLimit } : {}),
    ...(trialScanLimit !== undefined ? { trialScanLimit } : {}),
    ...(bonusPapers !== undefined ? { bonusPapers } : {}),
    ...(bonusScans !== undefined ? { bonusScans } : {}),
    ...(answerSheetEnabled !== undefined ? { answerSheetEnabled } : {}),
    ...(autoGenerateEnabled !== undefined ? { autoGenerateEnabled } : {}),
    ...(aiScanEnabled !== undefined ? { aiScanEnabled } : {}),
  };

  if (obj.mode === "BUNDLE") {
    const tier: PlanTierKey =
      obj.tier === "BASIC" || obj.tier === "STANDARD" || obj.tier === "PREMIUM"
        ? obj.tier
        : "STANDARD";
    const classGroups = Array.isArray(obj.classGroups)
      ? obj.classGroups.filter(
          (g): g is ClassGroupKey =>
            g === "PLAY_5" || g === "SIX_10" || g === "ELEVEN_12",
        )
      : [];

    let customLimits: SubscriptionEntitlements["customLimits"];
    if (obj.customLimits && typeof obj.customLimits === "object") {
      const parsed: NonNullable<SubscriptionEntitlements["customLimits"]> = {};
      const rawCustom = obj.customLimits as Record<string, unknown>;
      for (const g of CLASS_GROUP_KEYS) {
        const entry = rawCustom[g];
        if (entry && typeof entry === "object") {
          const e = entry as Record<string, unknown>;
          parsed[g] = {
            papers:
              "papers" in e ? nullableLimitOr(e.papers, null) : null,
            scans: "scans" in e ? nullableLimitOr(e.scans, null) : null,
          };
        }
      }
      if (Object.keys(parsed).length > 0) customLimits = parsed;
    }

    return {
      mode: "BUNDLE",
      tier,
      classGroups,
      resultCardEnabled,
      attendanceEnabled,
      ...(customLimits ? { customLimits } : {}),
      ...featureExtras,
    };
  }

  const allowedClassIds = Array.isArray(obj.allowedClassIds)
    ? obj.allowedClassIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];

  const allowedSubjects = Array.isArray(obj.allowedSubjects)
    ? obj.allowedSubjects
        .filter(
          (s): s is AllowedSubjectPair =>
            Boolean(s) &&
            typeof s === "object" &&
            typeof (s as AllowedSubjectPair).classId === "string" &&
            typeof (s as AllowedSubjectPair).subjectId === "string",
        )
        .map((s) => ({ classId: s.classId, subjectId: s.subjectId }))
    : [];

  return {
    mode: "CUSTOM",
    allowedClassIds,
    allowedSubjects,
    resultCardEnabled,
    attendanceEnabled,
    ...featureExtras,
  };
}

export function calculateBundlePriceBdt(
  config: PlanPricingConfig,
  tier: PlanTierKey,
  classGroups: ClassGroupKey[],
  resultCardEnabled: boolean,
  attendanceEnabled = false,
): number {
  const uniqueGroups = Array.from(new Set(classGroups));
  let total = 0;
  for (const g of uniqueGroups) {
    total += config.tiers[tier].prices[g];
  }
  if (resultCardEnabled) {
    total += config.resultCardPriceBdt;
  }
  if (attendanceEnabled) {
    total += config.attendancePriceBdt;
  }
  if (uniqueGroups.length > 0) {
    total += config.serviceFeeBdt;
  }
  return total;
}

export function calculateCustomPriceBdt(
  config: PlanPricingConfig,
  selectedClasses: { level: number }[],
  selectedSubjectsCount: number,
  resultCardEnabled: boolean,
  attendanceEnabled = false,
): number {
  let total = 0;
  for (const cls of selectedClasses) {
    total +=
      cls.level <= 5
        ? config.perClassPlay5PriceBdt
        : config.perClass6To12PriceBdt;
  }
  total += Math.max(0, selectedSubjectsCount) * config.perSubjectPriceBdt;
  if (resultCardEnabled) {
    total += config.resultCardPriceBdt;
  }
  if (attendanceEnabled) {
    total += config.attendancePriceBdt;
  }
  return total;
}
