import type { MessageKey } from "@/i18n/translate";

export const INSTITUTION_TYPES = [
  "KINDERGARTEN",
  "SCHOOL",
  "SCHOOL_AND_COLLEGE",
  "COLLEGE",
  "MADRASA",
  "COACHING_CENTER",
] as const;

export type InstitutionTypeValue = (typeof INSTITUTION_TYPES)[number];

export const INSTITUTION_TYPE_LABEL: Record<InstitutionTypeValue, MessageKey> = {
  KINDERGARTEN: "Kindergarten / Primary",
  SCHOOL: "School",
  SCHOOL_AND_COLLEGE: "School & College",
  COLLEGE: "College",
  MADRASA: "Madrasa",
  COACHING_CENTER: "Coaching center",
};

export const CLASS_LEVEL_ITEMS: readonly {
  level: number;
  short: string;
  label: string;
  labelBn: string;
}[] = [
  { level: -1, short: "Play", label: "Play", labelBn: "প্লে" },
  { level: 0, short: "Nursery", label: "Nursery", labelBn: "নার্সারি" },
  { level: 1, short: "1", label: "Class 1", labelBn: "১ম শ্রেণি" },
  { level: 2, short: "2", label: "Class 2", labelBn: "২য় শ্রেণি" },
  { level: 3, short: "3", label: "Class 3", labelBn: "৩য় শ্রেণি" },
  { level: 4, short: "4", label: "Class 4", labelBn: "৪র্থ শ্রেণি" },
  { level: 5, short: "5", label: "Class 5", labelBn: "৫ম শ্রেণি" },
  { level: 6, short: "6", label: "Class 6", labelBn: "৬ষ্ঠ শ্রেণি" },
  { level: 7, short: "7", label: "Class 7", labelBn: "৭ম শ্রেণি" },
  { level: 8, short: "8", label: "Class 8", labelBn: "৮ম শ্রেণি" },
  { level: 9, short: "9", label: "Class 9", labelBn: "৯ম শ্রেণি" },
  { level: 10, short: "10", label: "Class 10", labelBn: "১০ম শ্রেণি" },
  { level: 11, short: "11", label: "Class 11", labelBn: "একাদশ" },
  { level: 12, short: "12", label: "Class 12", labelBn: "দ্বাদশ" },
];

export const ALL_CLASS_LEVELS = CLASS_LEVEL_ITEMS.map((c) => c.level);

export const CLASS_RANGE_PRESETS: readonly {
  id: string;
  label: string;
  levels: number[];
}[] = [
  { id: "play-5", label: "Play – 5", levels: [-1, 0, 1, 2, 3, 4, 5] },
  { id: "play-10", label: "Play – 10", levels: [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
  { id: "6-10", label: "6 – 10", levels: [6, 7, 8, 9, 10] },
  { id: "6-12", label: "6 – 12", levels: [6, 7, 8, 9, 10, 11, 12] },
  { id: "11-12", label: "11 – 12", levels: [11, 12] },
  { id: "all", label: "Play – 12", levels: [...ALL_CLASS_LEVELS] },
];

export const DEFAULT_CLASS_LEVELS_BY_TYPE: Record<InstitutionTypeValue, number[]> = {
  KINDERGARTEN: [-1, 0, 1, 2, 3, 4, 5],
  SCHOOL: [6, 7, 8, 9, 10],
  SCHOOL_AND_COLLEGE: [...ALL_CLASS_LEVELS],
  COLLEGE: [11, 12],
  MADRASA: [...ALL_CLASS_LEVELS],
  COACHING_CENTER: [...ALL_CLASS_LEVELS],
};

export function normalizeClassLevels(levels: unknown): number[] | null {
  if (!Array.isArray(levels)) return null;
  const valid = new Set(ALL_CLASS_LEVELS);
  const unique = Array.from(
    new Set(
      levels
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && valid.has(n)),
    ),
  ).sort((a, b) => a - b);
  return unique.length > 0 ? unique : null;
}

export function readEnabledClassLevels(settings: unknown): number[] | null {
  if (!settings || typeof settings !== "object") return null;
  const raw = (settings as Record<string, unknown>).enabledClassLevels;
  const normalized = normalizeClassLevels(raw);
  if (!normalized || normalized.length >= ALL_CLASS_LEVELS.length) return null;
  return normalized;
}

export function mergeEnabledClassLevels(
  settings: unknown,
  levels: number[] | null,
): Record<string, unknown> {
  const base =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? { ...(settings as Record<string, unknown>) }
      : {};
  const normalized = normalizeClassLevels(levels);
  if (!normalized || normalized.length >= ALL_CLASS_LEVELS.length) {
    delete base.enabledClassLevels;
  } else {
    base.enabledClassLevels = normalized;
  }
  return base;
}

export function filterClassesByEnabledLevels<T extends { level: number }>(
  classes: T[],
  enabledLevels: number[] | null | undefined,
): T[] {
  if (!enabledLevels || enabledLevels.length === 0) return classes;
  const allowed = new Set(enabledLevels);
  const filtered = classes.filter((c) => allowed.has(c.level));
  return filtered.length > 0 ? filtered : classes;
}

export function classLevelDisplay(level: number, bengali = false): string {
  const found = CLASS_LEVEL_ITEMS.find((c) => c.level === level);
  if (!found) return String(level);
  return bengali ? found.labelBn : found.label;
}

export function formatClassRangeSummary(
  enabledLevels: number[] | null | undefined,
  bengali = false,
): string {
  if (!enabledLevels || enabledLevels.length === 0) {
    return bengali ? "সকল শ্রেণি (প্লে – দ্বাদশ)" : "All classes (Play – 12)";
  }
  const sorted = [...enabledLevels].sort((a, b) => a - b);
  if (sorted.length === 1) return classLevelDisplay(sorted[0], bengali);
  const isContiguous = sorted.every(
    (lvl, idx) => idx === 0 || lvl === sorted[idx - 1] + 1,
  );
  if (isContiguous) {
    return `${classLevelDisplay(sorted[0], bengali)} – ${classLevelDisplay(sorted[sorted.length - 1], bengali)}`;
  }
  return sorted.map((lvl) => classLevelDisplay(lvl, bengali)).join(", ");
}
