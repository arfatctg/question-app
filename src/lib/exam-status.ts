import type { ExamStatus, PaperStatus, PaperType } from "@prisma/client";

const DAY = 24 * 60 * 60 * 1000;

export type ExamStatusSource = {
  status: ExamStatus;
  statusOverride: boolean;
  startDate: Date | null;
  endDate: Date | null;
};

/**
 * Dates drive the lifecycle unless the exam was archived or an explicit
 * status was saved. The end date counts as the whole final day.
 */
export function deriveExamStatus(
  exam: ExamStatusSource,
  now = new Date(),
): ExamStatus {
  if (exam.status === "ARCHIVED") return "ARCHIVED";
  if (exam.statusOverride) return exam.status;
  if (!exam.startDate && !exam.endDate) return exam.status;

  const start = exam.startDate?.getTime() ?? null;
  const end = exam.endDate?.getTime() ?? null;

  if (start !== null && now.getTime() < start) return "SCHEDULED";
  if (end !== null && now.getTime() >= end + DAY) return "COMPLETED";
  return "RUNNING";
}

export const EXAM_STATUS_LABEL: Record<ExamStatus, string> = {
  SCHEDULED: "Scheduled",
  RUNNING: "Running",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};

export const PAPER_STATUS_LABEL: Record<PaperStatus, string> = {
  DRAFT: "Draft",
  IN_PROGRESS: "In progress",
  COMPLETE: "Complete",
  FINALIZED: "Finalised",
};

export type SlotBlueprint = Record<
  PaperType,
  { targetCount: number; targetMarks: number }
>;

export const SLOT_DEFAULTS: SlotBlueprint = {
  MCQ: { targetCount: 25, targetMarks: 25 },
  CQ: { targetCount: 5, targetMarks: 50 },
  MIXED: { targetCount: 14, targetMarks: 100 },
};

export const PAPER_TYPE_LABEL: Record<PaperType, string> = {
  MCQ: "MCQ",
  CQ: "CQ",
  MIXED: "Primary (class 1–5)",
};

export function slotTargets(slot: {
  paperType: PaperType;
  targetCount: number | null;
  targetMarks: number | null;
}) {
  const defaults = SLOT_DEFAULTS[slot.paperType];
  return {
    count: slot.targetCount ?? defaults.targetCount,
    marks: slot.targetMarks ?? defaults.targetMarks,
  };
}

export function slotProgress(selected: number, target: number) {
  const safeTarget = Math.max(0, target);
  const safeSelected = Math.max(0, selected);
  return {
    selected: safeSelected,
    target: safeTarget,
    complete: safeTarget > 0 && safeSelected >= safeTarget,
    percent:
      safeTarget > 0
        ? Math.min(100, Math.round((safeSelected / safeTarget) * 100))
        : 0,
  };
}

export function dateInputValue(date: Date | null) {
  if (!date) return "";
  return date.toISOString().slice(0, 10);
}
