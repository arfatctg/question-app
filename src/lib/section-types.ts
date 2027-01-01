import { cache } from "react";
import type { PrimarySectionShape } from "@prisma/client";
import { db } from "@/lib/db";
import {
  SHAPE_STORAGE_TYPE,
  type SectionShape,
  type SectionTypeOption,
} from "@/lib/group-kinds";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";

/**
 * The stored enum plus values whose migration has run but whose generated
 * client has not been rebuilt yet (the dev server holds the old client).
 */
export type DbSectionShape =
  | PrimarySectionShape
  | "GAP_FILL"
  | "TABLE_COMPLETION"
  | "MCQ_STIMULUS";

const SHAPE_FROM_DB: Record<DbSectionShape, SectionShape> = {
  PAIR: "pair",
  TOPIC: "topic",
  MCQ: "mcq",
  MATCHING: "matching",
  TABLE: "table",
  PARTS: "parts",
  GAP_FILL: "gap_fill",
  TABLE_COMPLETION: "table_completion",
  MCQ_STIMULUS: "mcq_stimulus",
};

export const SHAPE_TO_DB: Record<SectionShape, DbSectionShape> = {
  pair: "PAIR",
  topic: "TOPIC",
  mcq: "MCQ",
  matching: "MATCHING",
  table: "TABLE",
  parts: "PARTS",
  gap_fill: "GAP_FILL",
  table_completion: "TABLE_COMPLETION",
  mcq_stimulus: "MCQ_STIMULUS",
};

export const sectionTypeSelect = {
  id: true,
  key: true,
  label: true,
  labelBn: true,
  instruction: true,
  instructionBn: true,
  shape: true,
  perItemMarks: true,
  defaultChoose: true,
  defaultGroupDisplay: true,
  order: true,
  isActive: true,
  targets: {
    select: {
      classId: true,
      subjectId: true,
      isDefault: true,
      class: { select: { level: true } },
    },
  },
} as const;

type SectionTypeRow = {
  id: string;
  key: string;
  label: string;
  labelBn: string;
  instruction: string;
  instructionBn: string;
  shape: DbSectionShape;
  perItemMarks: number;
  defaultChoose: number;
  defaultGroupDisplay: string;
  order: number;
  isActive: boolean;
  targets: {
    classId: string;
    subjectId: string;
    isDefault: boolean;
    class: { level: number };
  }[];
};

export function toSectionTypeOption(row: SectionTypeRow): SectionTypeOption {
  const targets = row.targets.map((entry) => ({
    classId: entry.classId,
    subjectId: entry.subjectId,
    level: entry.class.level,
    isDefault: entry.isDefault,
  }));
  return {
    id: row.id,
    key: row.key,
    label: row.label,
    labelBn: row.labelBn,
    instruction: row.instruction,
    instructionBn: row.instructionBn,
    shape: SHAPE_FROM_DB[row.shape],
    perItemMarks: row.perItemMarks,
    defaultChoose: row.defaultChoose,
    defaultGroupDisplay:
      row.defaultGroupDisplay === "grouped" || row.defaultGroupDisplay === "inline"
        ? row.defaultGroupDisplay
        : "list",
    order: row.order,
    isActive: row.isActive,
    targets,
    classLevels: Array.from(new Set(targets.map((entry) => entry.level))).sort(
      (a, b) => a - b,
    ),
  };
}

/** Every section type, including disabled ones, for the admin and editors. */
export const loadSectionTypes = cache(async (): Promise<SectionTypeOption[]> => {
  const rows = await db.primarySectionType.findMany({
    orderBy: [{ order: "asc" }, { label: "asc" }],
    select: sectionTypeSelect,
  });
  return rows.map(toSectionTypeOption);
});

export async function loadActiveSectionTypes(): Promise<SectionTypeOption[]> {
  return (await loadSectionTypes()).filter((type) => type.isActive);
}

/** Active types offered for a class level and subject, in admin order. */
export async function sectionTypesForSubject(level: number, subjectId: string) {
  return (await loadActiveSectionTypes()).filter((type) =>
    type.targets.some(
      (target) => target.level === level && target.subjectId === subjectId,
    ),
  );
}

/**
 * Active types offered for a class and subject. Targets are stored on the class
 * that owns the curriculum, so a class sharing another class's curriculum
 * (10 → 9) sees that class's types.
 */
export async function sectionTypesForClassSubject(
  classId: string,
  subjectId: string,
): Promise<SectionTypeOption[]> {
  const ownerId = await curriculumOwnerClassId(classId);
  return (await loadActiveSectionTypes())
    .filter((type) =>
      type.targets.some(
        (target) => target.classId === ownerId && target.subjectId === subjectId,
      ),
    )
    .map((type) => ({
      ...type,
      defaultSelected: type.targets.some(
        (target) =>
          target.classId === ownerId &&
          target.subjectId === subjectId &&
          target.isDefault,
      ),
    }));
}

/** Resolves a chosen question type for a class+subject write. */
export async function questionTypeForClassSubject(
  keyOrId: string,
  classId: string,
  subjectId: string,
): Promise<SectionTypeOption | null> {
  const types = await sectionTypesForClassSubject(classId, subjectId);
  return (
    types.find((type) => type.id === keyOrId || type.key === keyOrId) ?? null
  );
}

/**
 * The registry key a draft should be stored under: the type the scan or the
 * author picked, when it is offered for this class+subject and its shape stores
 * the draft's type; otherwise the fallback for that type (MCQ or CQ).
 */
export function resolveDraftQuestionTypeKey(
  draft: {
    type: "MCQ" | "CQ";
    questionTypeKey?: string | null;
    parts?: readonly unknown[];
    passage?: string;
    tableCompletion?: unknown;
    matchingColumns?: unknown;
    sentenceOrder?: unknown;
  },
  registeredTypes: readonly SectionTypeOption[],
  fallback: SectionTypeOption | null,
): string | null {
  const typed = draft.questionTypeKey
    ? registeredTypes.find((type) => type.key === draft.questionTypeKey)
    : undefined;
  if (typed && SHAPE_STORAGE_TYPE[typed.shape] === draft.type) return typed.key;
  // A single-prompt CQ with no lettered parts or structured grid is a short/topic
  // question rather than a multi-part creative (srijonshil) question.
  if (
    draft.type === "CQ" &&
    (!draft.parts || draft.parts.length === 0) &&
    !draft.tableCompletion &&
    !draft.matchingColumns &&
    !draft.sentenceOrder &&
    !draft.passage?.trim()
  ) {
    const shortType = registeredTypes.find((type) => type.shape === "pair");
    if (shortType) return shortType.key;
  }
  return fallback?.key ?? null;
}

/**
 * The type a question of this shape falls back to when nothing was chosen —
 * the first of its shape offered for the class+subject.
 */
export async function defaultQuestionTypeForShape(
  classId: string,
  subjectId: string,
  shape: SectionShape,
): Promise<SectionTypeOption | null> {
  const types = await sectionTypesForClassSubject(classId, subjectId);
  return types.find((type) => type.shape === shape) ?? null;
}

/** Resolves a saved section's kind against the DB registry for a class+subject. */
export async function sectionTypeForTarget(
  keyOrId: string,
  level: number,
  subjectId: string,
): Promise<SectionTypeOption | null> {
  const type = (await loadSectionTypes()).find(
    (entry) => entry.id === keyOrId || entry.key === keyOrId,
  );
  if (!type || !type.isActive) return null;
  if (
    !type.targets.some(
      (target) => target.level === level && target.subjectId === subjectId,
    )
  ) {
    return null;
  }
  return type;
}
