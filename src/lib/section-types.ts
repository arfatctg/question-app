import { cache } from "react";
import type { PrimarySectionShape } from "@prisma/client";
import { db } from "@/lib/db";
import type { GroupShape, SectionTypeOption } from "@/lib/group-kinds";

const SHAPE_FROM_DB: Record<PrimarySectionShape, GroupShape> = {
  PAIR: "pair",
  TOPIC: "topic",
  MCQ: "mcq",
  MATCHING: "matching",
  TABLE: "table",
};

export const SHAPE_TO_DB: Record<GroupShape, PrimarySectionShape> = {
  pair: "PAIR",
  topic: "TOPIC",
  mcq: "MCQ",
  matching: "MATCHING",
  table: "TABLE",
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
  order: true,
  isActive: true,
  targets: {
    select: {
      classId: true,
      subjectId: true,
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
  shape: PrimarySectionShape;
  perItemMarks: number;
  defaultChoose: number;
  order: number;
  isActive: boolean;
  targets: {
    classId: string;
    subjectId: string;
    class: { level: number };
  }[];
};

export function toSectionTypeOption(row: SectionTypeRow): SectionTypeOption {
  const targets = row.targets.map((entry) => ({
    classId: entry.classId,
    subjectId: entry.subjectId,
    level: entry.class.level,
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
