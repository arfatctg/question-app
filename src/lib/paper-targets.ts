import type {
  ExamStatus,
  PaperStatus,
  PaperType,
  Prisma,
  QuestionType,
} from "@prisma/client";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { examScopeWhere, resolveExamScope } from "@/lib/exam-access";
import { deriveExamStatus } from "@/lib/exam-status";
import { canAccessPaper, resolvePaperScope } from "@/lib/paper-access";
import { effectivePaperMarks, groupPaperItems } from "@/lib/paper-groups";
import { buildQuestionSnapshot } from "@/lib/paper-queries";
import { parsePaperSectionRows, type PaperQuestionSnapshot } from "@/lib/paper-types";
import { MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { PERMISSIONS } from "@/lib/permissions";
import { paperCapacity } from "@/lib/quota";
import { curriculumClassIds } from "@/lib/taxonomy-alias";
import { can, tenantViewer, type TenantContext } from "@/lib/tenant";

export type PaperTarget = {
  id: string;
  title: string;
  setName: string | null;
  status: PaperStatus;
  itemCount: number;
  alreadyInPaper: number;
};

export type ExamSlotTarget = {
  id: string;
  classId: string;
  subjectId: string;
  paperType: PaperType;
  papers: PaperTarget[];
};

export type ExamTarget = {
  id: string;
  name: string;
  status: ExamStatus;
  startDate: string | null;
  endDate: string | null;
  slots: ExamSlotTarget[];
};

export type TargetGroup = {
  key: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  type: QuestionType;
  questions: { id: string; excerpt: string; marks: number }[];
};

export type PaperTargetsResult =
  | { ok: true; groups: TargetGroup[]; exams: ExamTarget[] }
  | { ok: false; error: string };

export type AddToPapersTarget = {
  key: string;
  /** An existing paper to append to. */
  paperId?: string | null;
  /** An exam slot whose paper should be created first. */
  slotId?: string | null;
  /** Printed set name for the paper created from the slot. */
  setName?: string | null;
};

export type AddedPaper = {
  paperId: string;
  title: string;
  className: string;
  subjectName: string;
  setName: string | null;
  added: number;
  skipped: number;
};

export type SkippedGroup = {
  className: string;
  subjectName: string;
  type: "MCQ" | "CQ";
  count: number;
};

export type AddToPapersResult =
  | {
      ok: true;
      added: number;
      skipped: number;
      papers: AddedPaper[];
      /** Groups left out because the exam has no slot for them. */
      skippedGroups: SkippedGroup[];
    }
  | { ok: false; error: string };

/**
 * Open exams that have a slot for at least one of the class·subject pairs, with
 * the papers of those slots. `questionIds` only feeds the "already there" counts.
 */
export async function loadExamPaperTargets(input: {
  tenant: TenantContext;
  classIds: string[];
  subjectIds: string[];
  questionIds: string[];
}): Promise<ExamTarget[]> {
  if (input.classIds.length === 0 || input.subjectIds.length === 0) return [];

  const viewer = tenantViewer(input.tenant);
  const examScope = resolveExamScope(
    viewer,
    input.tenant.membership?.permissions,
    PERMISSIONS.examView,
  );
  const ids = input.questionIds.filter(Boolean);

  // Only open exams that actually have a slot for one of these subjects: a
  // paper can only be filed against an exam's own slot.
  const examRows = await db.exam.findMany({
    where: {
      institutionId: input.tenant.institution.id,
      deletedAt: null,
      status: { not: "ARCHIVED" },
      slots: {
        some: {
          classId: { in: input.classIds },
          subjectId: { in: input.subjectIds },
        },
      },
      ...examScopeWhere(viewer, examScope),
    },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      name: true,
      status: true,
      statusOverride: true,
      startDate: true,
      endDate: true,
      slots: {
        where: {
          classId: { in: input.classIds },
          subjectId: { in: input.subjectIds },
        },
        orderBy: [
          { classId: "asc" },
          { subjectId: "asc" },
          { paperType: "asc" },
        ],
        select: {
          id: true,
          classId: true,
          subjectId: true,
          paperType: true,
          papers: {
            where: { deletedAt: null, status: { not: "FINALIZED" } },
            orderBy: [{ setName: "asc" }, { createdAt: "asc" }],
            select: {
              id: true,
              title: true,
              setName: true,
              paperType: true,
              status: true,
              _count: { select: { items: true } },
              items: {
                where: { questionId: { in: ids } },
                select: { questionId: true },
              },
            },
          },
        },
      },
    },
  });

  return examRows
    .map((exam) => ({
      id: exam.id,
      name: exam.name,
      status: deriveExamStatus(exam),
      startDate: exam.startDate?.toISOString() ?? null,
      endDate: exam.endDate?.toISOString() ?? null,
      slots: exam.slots.map((slot) => ({
        id: slot.id,
        classId: slot.classId,
        subjectId: slot.subjectId,
        paperType: slot.paperType,
        papers: slot.papers
          .filter((paper) => paper.paperType === slot.paperType)
          .map((paper) => ({
            id: paper.id,
            title: paper.title,
            setName: paper.setName,
            status: paper.status,
            itemCount: paper._count.items,
            alreadyInPaper: paper.items.length,
          })),
      })),
    }))
    .filter((exam) => exam.status !== "COMPLETED" && exam.status !== "ARCHIVED");
}

export type PlaceableQuestion = {
  id: string;
  type: QuestionType;
  language: "BN" | "EN" | "MIXED";
  marks: number | null;
  payload: Prisma.JsonValue;
  fingerprint: string | null;
  source: string | null;
  version: number;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  chapterId: string | null;
  lessonId: string | null;
  institutionId: string | null;
  createdById: string | null;
  className: string;
  subjectName: string;
};

/**
 * Appends the questions to the chosen papers, creating a paper per slot when a
 * target names one. Groups without a target (the exam has no such slot) are
 * reported back instead of failing the whole selection.
 */
export async function placeQuestionsInPapers(input: {
  tenant: TenantContext;
  questions: PlaceableQuestion[];
  targets: AddToPapersTarget[];
  hintClass: { id: string; name: string } | null;
  /** Every class id that shares the hint class's curriculum owner. */
  hintGroup: string[];
  surface: string;
}): Promise<AddToPapersResult> {
  const t = await getT();
  const { tenant } = input;
  const viewer = tenantViewer(tenant);
  const classOf = (storedId: string) =>
    input.hintClass && input.hintGroup.includes(storedId)
      ? input.hintClass.id
      : storedId;

  const targets = new Map<string, AddToPapersTarget>();
  for (const target of input.targets ?? []) {
    if (target && typeof target.key === "string") targets.set(target.key, target);
  }

  // Section papers are placed only from inside their own builder.
  type PlaceablePaperQuestion = Omit<PlaceableQuestion, "type"> & {
    type: "MCQ" | "CQ";
  };
  const grouped = new Map<string, PlaceablePaperQuestion[]>();
  for (const question of input.questions) {
    if (question.type !== "MCQ" && question.type !== "CQ") continue;
    const placeable: PlaceablePaperQuestion = {
      ...question,
      type: question.type,
    };
    const key = `${classOf(placeable.classId)}:${placeable.subjectId}:${placeable.type}`;
    const group = grouped.get(key) ?? [];
    group.push(placeable);
    grouped.set(key, group);
  }

  const paperUpdateScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperUpdate,
  );
  const examScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examView,
  );

  const results: AddedPaper[] = [];
  const skippedGroups: SkippedGroup[] = [];

  for (const [key, groupQuestions] of grouped) {
    const groupClassId = classOf(groupQuestions[0].classId);
    const first = groupQuestions[0];
    const classLabel =
      input.hintClass && groupClassId === input.hintClass.id
        ? input.hintClass.name
        : first.className;
    const target = targets.get(key);

    // A group with no target is outside the chosen exam: leave it out and say
    // so, rather than failing the whole selection.
    if (!target || (!target.paperId && !target.slotId)) {
      skippedGroups.push({
        className: classLabel,
        subjectName: first.subjectName,
        type: first.type,
        count: groupQuestions.length,
      });
      continue;
    }

    let paperId = target.paperId ?? null;
    let createdPaperId: string | null = null;
    let paperTitle = "";
    let paperSetName: string | null = null;

    const allowedClassIds = Array.from(
      new Set([
        groupClassId,
        ...(await curriculumClassIds(groupClassId)),
        ...(input.hintClass && input.hintGroup.includes(groupClassId)
          ? input.hintGroup
          : []),
      ]),
    );

    if (paperId) {
      const paper = await db.paper.findFirst({
        where: {
          id: paperId,
          institutionId: tenant.institution.id,
          deletedAt: null,
          classId: { in: allowedClassIds },
          subjectId: first.subjectId,
          // A CQ paper may hold MCQ questions, printed under their own heading.
          paperType: first.type === "MCQ" ? { in: ["MCQ", "CQ"] } : first.type,
          OR: [{ examId: null }, { exam: { deletedAt: null } }],
        },
        select: {
          id: true,
          title: true,
          setName: true,
          status: true,
          totalMarks: true,
          institutionId: true,
          createdById: true,
          classId: true,
          subjectId: true,
        },
      });
      if (!paper || !canAccessPaper(viewer, paperUpdateScope, paper)) {
        return { ok: false, error: t("One of the selected papers is unavailable.") };
      }
      if (paper.status === "FINALIZED") {
        return {
          ok: false,
          error: t('"{title}" is finalised. Choose a draft paper instead.', {
            title: paper.title,
          }),
        };
      }
      paperTitle = paper.title;
      paperSetName = paper.setName;
    } else {
      if (!can(tenant, PERMISSIONS.paperCreate)) {
        return { ok: false, error: t("You do not have permission to create papers.") };
      }
      const slot = await db.examSlot.findFirst({
        where: {
          id: target.slotId as string,
          classId: { in: allowedClassIds },
          subjectId: first.subjectId,
          // A CQ paper may hold MCQ questions, printed under their own heading.
          paperType: first.type === "MCQ" ? { in: ["MCQ", "CQ"] } : first.type,
          exam: {
            institutionId: tenant.institution.id,
            deletedAt: null,
            ...examScopeWhere(viewer, examScope),
          },
        },
        select: {
          id: true,
          classId: true,
          subjectId: true,
          paperType: true,
          class: { select: { name: true } },
          subject: { select: { name: true } },
          exam: { select: { id: true } },
        },
      });
      if (!slot) {
        return { ok: false, error: t("That paper slot is unavailable.") };
      }

      const capacity = await paperCapacity(tenant.institution.id);
      if (!capacity.ok) return { ok: false, error: t.text(capacity.error) };

      const setName = (target.setName ?? "").trim().slice(0, 40);
      const base = `${slot.class.name} ${slot.subject.name} — ${slot.paperType}`;
      const created = await db.paper.create({
        data: {
          institutionId: tenant.institution.id,
          examId: slot.exam.id,
          slotId: slot.id,
          classId: slot.classId,
          subjectId: slot.subjectId,
          paperType: slot.paperType,
          setName: setName || null,
          title: setName ? `${base} · ${setName}` : base,
          status: "DRAFT",
          totalMarks: 0,
          createdById: tenant.user.id,
        },
        select: { id: true, title: true, setName: true },
      });
      paperId = created.id;
      createdPaperId = created.id;
      paperTitle = created.title;
      paperSetName = created.setName;
    }

    let outcome: Awaited<ReturnType<typeof appendQuestionsToPaper>> | null = null;
    try {
      outcome = await appendQuestionsToPaper({
        paperId,
        questions: groupQuestions,
      });
    } catch {
      outcome = null;
    }
    if (!outcome || !outcome.ok) {
      // Do not leave an empty paper behind when its first append fails.
      if (createdPaperId) {
        await db.paper
          .deleteMany({ where: { id: createdPaperId, items: { none: {} } } })
          .catch(() => undefined);
      }
      return {
        ok: false,
        error: outcome
          ? t.text(outcome.error)
          : t("Could not add the questions. Try again."),
      };
    }

    results.push({
      paperId,
      title: paperTitle,
      className: classLabel,
      subjectName: first.subjectName,
      setName: paperSetName,
      added: outcome.added,
      skipped: outcome.skipped,
    });

    await recordAudit({
      action: "paper.questions.added",
      entityType: "Paper",
      entityId: paperId,
      institutionId: tenant.institution.id,
      actorId: tenant.user.id,
      metadata: {
        added: outcome.added,
        skipped: outcome.skipped,
        surface: input.surface,
      },
    });
  }

  return {
    ok: true,
    added: results.reduce((sum, row) => sum + row.added, 0),
    skipped: results.reduce((sum, row) => sum + row.skipped, 0),
    papers: results,
    skippedGroups,
  };
}

export type PaperQuestionRow = {
  questionId: string;
  snapshot: PaperQuestionSnapshot;
  marks: number;
};

/**
 * Adds already-built rows to a paper, skipping ones the paper already holds.
 * The snapshot is stored as-is, so any question type can be appended.
 */
export async function appendRowsToPaper(input: {
  paperId: string;
  rows: PaperQuestionRow[];
}): Promise<
  | { ok: true; added: number; skipped: number; addedIds: string[] }
  | { ok: false; error: string }
> {
  const t = await getT();
  const paper = await db.paper.findFirst({
    where: { id: input.paperId, deletedAt: null },
    select: {
      id: true,
      title: true,
      status: true,
      sections: {
        orderBy: { order: "asc" },
        select: { title: true, payload: true },
      },
      items: {
        orderBy: { position: "desc" },
        select: { questionId: true, marks: true, position: true, snapshot: true },
      },
    },
  });
  if (!paper) return { ok: false, error: t("That paper is unavailable.") };

  const existingIds = new Set(paper.items.map((item) => item.questionId));
  const fresh = input.rows.filter((row) => !existingIds.has(row.questionId));
  const skipped = input.rows.length - fresh.length;

  const room = MAX_PAPER_ITEMS - paper.items.length;
  if (fresh.length > room) {
    return {
      ok: false,
      error: t('"{paper}" can hold {max} questions; only {room} more will fit.', {
        paper: paper.title,
        max: MAX_PAPER_ITEMS,
        room: Math.max(room, 0),
      }),
    };
  }
  if (fresh.length === 0) return { ok: true, added: 0, skipped, addedIds: [] };

  const lastPosition = paper.items.length
    ? Math.max(...paper.items.map((item) => item.position))
    : -1;

  const markedItems = [
    ...paper.items.map((item) => ({
      position: item.position,
      questionId: item.questionId,
      marks: item.marks ?? 0,
      snapshot: item.snapshot,
    })),
    ...fresh.map((row, index) => ({
      position: lastPosition + 1 + index,
      questionId: row.questionId,
      marks: row.marks,
      snapshot: row.snapshot as unknown as Prisma.JsonValue,
    })),
  ].sort((a, b) => a.position - b.position);
  const totalMarks = effectivePaperMarks(
    groupPaperItems(
      markedItems.map(({ questionId, marks, snapshot }) => ({
        questionId,
        marks,
        snapshot: snapshot as unknown as PaperQuestionSnapshot,
      })),
      parsePaperSectionRows(paper.sections),
    ),
  );

  const nextStatus: PaperStatus =
    paper.status === "COMPLETE" ? "COMPLETE" : "IN_PROGRESS";

  await db.$transaction(
    async (tx) => {
      await tx.paperItem.createMany({
        data: fresh.map((row, index) => ({
          paperId: input.paperId,
          questionId: row.questionId,
          position: lastPosition + 1 + index,
          marks: row.marks,
          snapshot: row.snapshot as unknown as Prisma.InputJsonValue,
        })),
      });
      await tx.paper.update({
        where: { id: input.paperId },
        data: { totalMarks, status: nextStatus },
      });
    },
    // Large batches on a busy database can outlast Prisma's 5-second default.
    { timeout: 20_000 },
  );

  return {
    ok: true,
    added: fresh.length,
    skipped,
    addedIds: fresh.map((row) => row.questionId),
  };
}

async function appendQuestionsToPaper(input: {
  paperId: string;
  questions: PlaceableQuestion[];
}): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
  const t = await getT();
  const rows: PaperQuestionRow[] = [];
  for (const question of input.questions) {
    const snapshot = buildQuestionSnapshot(question);
    if (!snapshot) {
      return {
        ok: false,
        error: t("One of the selected questions could not be read."),
      };
    }
    rows.push({
      questionId: question.id,
      snapshot,
      marks: question.marks && question.marks > 0 ? question.marks : 1,
    });
  }
  return appendRowsToPaper({ paperId: input.paperId, rows });
}
