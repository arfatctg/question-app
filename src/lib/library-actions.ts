"use server";

import type {
  ExamStatus,
  PaperStatus,
  Prisma,
  QuestionDifficulty,
  QuestionType,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { examScopeWhere, resolveExamScope } from "@/lib/exam-access";
import { deriveExamStatus } from "@/lib/exam-status";
import { canAccessPaper, resolvePaperScope, resolveQuestionScope } from "@/lib/paper-access";
import { buildQuestionSnapshot, questionVisibilityWhere } from "@/lib/paper-queries";
import type { PaperQuestionSnapshot } from "@/lib/paper-types";
import { MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";
import { paperCapacity, questionCapacity } from "@/lib/quota";
import {
  parseQuestionPayload,
  questionExcerpt,
  validateQuestionDraft,
  type QuestionDraft,
  type QuestionDraftPart,
} from "@/lib/questions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { requireWriteAccess } from "@/lib/subscription-access";
import { curriculumClassIds } from "@/lib/taxonomy-alias";
import { can, getTenantContext, tenantViewer } from "@/lib/tenant";

async function openLibrary(permission: "questionUpdate" | "questionDelete") {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) {
    return {
      ok: false as const,
      error: t("Your session expired. Sign in again."),
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false as const, error: t.text(write.error) };
  const viewer = tenantViewer(tenant);
  const key =
    permission === "questionUpdate"
      ? PERMISSIONS.questionUpdate
      : PERMISSIONS.questionDelete;
  const scope = tenant.user.isPlatformAdmin
    ? "ALL"
    : permissionScope(tenant.membership?.permissions, key);
  if (!scope) {
    return {
      ok: false as const,
      error:
        permission === "questionUpdate"
          ? t("You do not have permission to edit questions.")
          : t("You do not have permission to delete questions."),
    };
  }
  return { ok: true as const, session: { tenant, viewer }, scope };
}

export type LibraryQuestionEditInput = {
  questionId: string;
  language: "BN" | "EN" | "MIXED";
  stem: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  parts: QuestionDraftPart[];
  marks: number | null;
  source: string;
  difficulty: QuestionDifficulty | "";
};

export type LibrarySaveResult =
  | {
      ok: true;
      questionId: string;
      forked: boolean;
      existed: boolean;
      version: number;
      marks: number | null;
      language: "BN" | "EN" | "MIXED";
      difficulty: QuestionDifficulty | null;
      payload: ReturnType<typeof parseQuestionPayload>;
    }
  | { ok: false; error: string };

const taxonomyFields = {
  classId: true,
  subjectId: true,
  classSubjectId: true,
  chapterId: true,
  lessonId: true,
} as const;

const mediaLinks = {
  media: { select: { mediaId: true, role: true, order: true } },
} as const;

/**
 * Global bank questions fork on save; institution-owned questions update in
 * place. A second edit of the same global question reuses the first copy.
 */
export async function saveLibraryQuestion(
  input: LibraryQuestionEditInput,
): Promise<LibrarySaveResult> {
  const t = await getT();
  const opened = await openLibrary("questionUpdate");
  if (!opened.ok) return { ok: false, error: opened.error };
  const { tenant } = opened.session;

  const question = await db.question.findFirst({
    where: {
      id: input.questionId,
      deletedAt: null,
      OR: [
        { institutionId: null, status: "PUBLISHED" },
        { institutionId: tenant.institution.id },
      ],
    },
    select: {
      id: true,
      institutionId: true,
      type: true,
      status: true,
      createdById: true,
      ...taxonomyFields,
      ...mediaLinks,
    },
  });
  if (!question) {
    return { ok: false, error: t("That question is no longer available.") };
  }

  const isGlobal = question.institutionId === null;
  if (
    !isGlobal &&
    opened.scope !== "ALL" &&
    question.createdById !== tenant.user.id
  ) {
    return { ok: false, error: t("You can only edit questions you created.") };
  }

  const draft: QuestionDraft = {
    type: question.type,
    language: input.language,
    stem: input.stem,
    options: input.options,
    correctIndex: input.correctIndex,
    explanation: input.explanation,
    parts: input.parts,
    marks: input.marks,
    source: input.source,
  };
  const validation = validateQuestionDraft(draft);
  if (!validation.ok) return { ok: false, error: t.text(validation.error) };

  const difficulty = input.difficulty || null;
  const fingerprint = buildFingerprint(question.type, validation.payload);

  if (!isGlobal) {
    const updated = await db.question.update({
      where: { id: question.id },
      data: {
        language: input.language,
        difficulty,
        payload: validation.payload as unknown as Prisma.InputJsonValue,
        marks: validation.marks,
        searchText: validation.searchText,
        fingerprint,
        source: input.source.trim().slice(0, 200) || null,
        version: { increment: 1 },
      },
      select: { version: true },
    });

    await recordAudit({
      action: "question.updated",
      entityType: "Question",
      entityId: question.id,
      institutionId: tenant.institution.id,
      actorId: tenant.user.id,
      metadata: { version: updated.version, surface: "library" },
    });

    revalidatePath("/library");
    revalidatePath("/papers");
    return {
      ok: true,
      questionId: question.id,
      forked: false,
      existed: true,
      version: updated.version,
      marks: validation.marks,
      language: input.language,
      difficulty,
      payload: validation.payload,
    };
  }

  if (!can(tenant, PERMISSIONS.questionCreate)) {
    return { ok: false, error: t("You do not have permission to copy questions.") };
  }

  const existing = await db.question.findFirst({
    where: {
      institutionId: tenant.institution.id,
      originQuestionId: question.id,
      deletedAt: null,
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdById: true },
  });

  if (existing) {
    if (opened.scope !== "ALL" && existing.createdById !== tenant.user.id) {
      return {
        ok: false,
        error: t("Your institution already has a copy of this question."),
      };
    }
    const updated = await db.question.update({
      where: { id: existing.id },
      data: {
        language: input.language,
        difficulty,
        payload: validation.payload as unknown as Prisma.InputJsonValue,
        marks: validation.marks,
        searchText: validation.searchText,
        fingerprint,
        source: input.source.trim().slice(0, 200) || "Global bank copy",
        version: { increment: 1 },
      },
      select: { version: true },
    });

    await recordAudit({
      action: "question.updated",
      entityType: "Question",
      entityId: existing.id,
      institutionId: tenant.institution.id,
      actorId: tenant.user.id,
      metadata: {
        version: updated.version,
        originQuestionId: question.id,
        surface: "library",
      },
    });

    revalidatePath("/library");
    revalidatePath("/papers");
    return {
      ok: true,
      questionId: existing.id,
      forked: true,
      existed: true,
      version: updated.version,
      marks: validation.marks,
      language: input.language,
      difficulty,
      payload: validation.payload,
    };
  }

  const capacity = await questionCapacity(tenant.institution.id);
  if (!capacity.ok) {
    return {
      ok: false,
      error: t(
        "Your plan allows {limit} questions and all of them are in use. Free space before saving a copy.",
        { limit: capacity.limit ?? 0 },
      ),
    };
  }

  const copy = await db.question.create({
    data: {
      institutionId: tenant.institution.id,
      ...pickTaxonomy(question),
      type: question.type,
      status: "PUBLISHED",
      language: input.language,
      difficulty,
      marks: validation.marks,
      payload: validation.payload as unknown as Prisma.InputJsonValue,
      searchText: validation.searchText,
      fingerprint,
      source: input.source.trim().slice(0, 200) || "Global bank copy",
      originQuestionId: question.id,
      createdById: tenant.user.id,
      media: {
        create: question.media.map((link) => ({
          mediaId: link.mediaId,
          role: link.role,
          order: link.order,
        })),
      },
    },
    select: { id: true, version: true },
  });

  await recordAudit({
    action: "question.forked",
    entityType: "Question",
    entityId: copy.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { originQuestionId: question.id, surface: "library" },
  });

  revalidatePath("/library");
  revalidatePath("/papers");
  return {
    ok: true,
    questionId: copy.id,
    forked: true,
    existed: false,
    version: copy.version,
    marks: validation.marks,
    language: input.language,
    difficulty,
    payload: validation.payload,
  };
}

function pickTaxonomy(question: Record<string, unknown>) {
  return {
    classId: question.classId as string,
    subjectId: question.subjectId as string,
    classSubjectId: question.classSubjectId as string,
    chapterId: (question.chapterId as string | null) ?? null,
    lessonId: (question.lessonId as string | null) ?? null,
  };
}

export type LibraryDeleteResult =
  | { ok: true }
  | { ok: false; error: string };

export async function deleteLibraryQuestion(
  questionId: string,
): Promise<LibraryDeleteResult> {
  const t = await getT();
  const opened = await openLibrary("questionDelete");
  if (!opened.ok) return { ok: false, error: opened.error };
  const { tenant } = opened.session;

  const question = await db.question.findFirst({
    where: {
      id: questionId,
      institutionId: tenant.institution.id,
      deletedAt: null,
      ...(opened.scope === "ALL" ? {} : { createdById: tenant.user.id }),
    },
    select: { id: true },
  });
  if (!question) {
    return {
      ok: false,
      error: t("Only your institution's own questions can be removed."),
    };
  }

  await db.question.update({
    where: { id: question.id },
    data: { deletedAt: new Date() },
  });

  await recordAudit({
    action: "question.deleted",
    entityType: "Question",
    entityId: question.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
  });

  revalidatePath("/library");
  return { ok: true };
}

export async function restoreLibraryQuestion(
  questionId: string,
): Promise<LibraryDeleteResult> {
  const t = await getT();
  const opened = await openLibrary("questionUpdate");
  if (!opened.ok) return { ok: false, error: opened.error };
  const { tenant } = opened.session;

  const question = await db.question.findFirst({
    where: {
      id: questionId,
      institutionId: tenant.institution.id,
      deletedAt: { not: null },
      ...(opened.scope === "ALL" ? {} : { createdById: tenant.user.id }),
    },
    select: { id: true },
  });
  if (!question) return { ok: false, error: t("That question is not in the trash.") };

  const capacity = await questionCapacity(tenant.institution.id);
  if (!capacity.ok) {
    return {
      ok: false,
      error: t(
        "Your plan allows {limit} questions and all of them are in use. Remove another question before restoring this one.",
        { limit: capacity.limit ?? 0 },
      ),
    };
  }

  await db.question.update({
    where: { id: question.id },
    data: { deletedAt: null },
  });

  await recordAudit({
    action: "question.restored",
    entityType: "Question",
    entityId: question.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
  });

  revalidatePath("/library");
  return { ok: true };
}

export type LibraryPaperTarget = {
  id: string;
  title: string;
  setName: string | null;
  status: PaperStatus;
  itemCount: number;
  alreadyInPaper: number;
};

export type LibraryExamSlotTarget = {
  id: string;
  classId: string;
  subjectId: string;
  paperType: QuestionType;
  papers: LibraryPaperTarget[];
};

export type LibraryExamTarget = {
  id: string;
  name: string;
  status: ExamStatus;
  startDate: string | null;
  endDate: string | null;
  slots: LibraryExamSlotTarget[];
};

export type LibraryTargetGroup = {
  key: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  type: QuestionType;
  questions: { id: string; excerpt: string; marks: number }[];
};

export type LibraryTargetsResult =
  | {
      ok: true;
      groups: LibraryTargetGroup[];
      exams: LibraryExamTarget[];
    }
  | { ok: false; error: string };

export async function loadLibraryPaperTargets(
  questionIds: string[],
  classId?: string,
): Promise<LibraryTargetsResult> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: t("Your session expired. Sign in again.") };
  if (
    !can(tenant, PERMISSIONS.paperView) &&
    !can(tenant, PERMISSIONS.paperCreate) &&
    !can(tenant, PERMISSIONS.libraryView)
  ) {
    return { ok: false, error: t("You do not have permission to add to papers.") };
  }

  const ids = Array.from(new Set(questionIds.filter(Boolean))).slice(
    0,
    MAX_PAPER_ITEMS,
  );
  if (ids.length === 0) return { ok: false, error: t("Select at least one question.") };

  const viewer = tenantViewer(tenant);
  const questionScope = resolveQuestionScope(viewer, tenant.membership?.permissions);

  const questions = await db.question.findMany({
    where: {
      id: { in: ids },
      deletedAt: null,
      AND: [questionVisibilityWhere(viewer, questionScope, tenant.institution.id)],
    },
    select: {
      id: true,
      classId: true,
      subjectId: true,
      type: true,
      marks: true,
      payload: true,
      class: { select: { name: true } },
      subject: { select: { name: true } },
    },
  });
  if (questions.length === 0) {
    return { ok: false, error: t("Those questions are no longer available.") };
  }

  // Questions stored against a curriculum owner belong to every class that
  // shares it, so a Class 10 user files them under Class 10's papers.
  const hintClass = classId
    ? await db.class.findUnique({
        where: { id: classId },
        select: { id: true, name: true },
      })
    : null;
  const hintGroup = hintClass ? await curriculumClassIds(hintClass.id) : [];
  const groupClassIdOf = (storedId: string) =>
    hintClass && hintGroup.includes(storedId) ? hintClass.id : storedId;

  const classIds = Array.from(
    new Set(questions.map((row) => groupClassIdOf(row.classId))),
  );
  const subjectIds = Array.from(new Set(questions.map((row) => row.subjectId)));

  const examScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examView,
  );

  // Only open exams that actually have a slot for one of these subjects: a
  // paper can only be filed against an exam's own slot.
  const examRows = await db.exam.findMany({
    where: {
      institutionId: tenant.institution.id,
      deletedAt: null,
      status: { not: "ARCHIVED" },
      slots: { some: { classId: { in: classIds }, subjectId: { in: subjectIds } } },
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
        where: { classId: { in: classIds }, subjectId: { in: subjectIds } },
        orderBy: [{ classId: "asc" }, { subjectId: "asc" }, { paperType: "asc" }],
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
              items: { where: { questionId: { in: ids } }, select: { questionId: true } },
            },
          },
        },
      },
    },
  });

  const exams: LibraryExamTarget[] = examRows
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

  const groups = new Map<string, LibraryTargetGroup>();
  for (const row of questions) {
    const groupClassId = groupClassIdOf(row.classId);
    const key = `${groupClassId}:${row.subjectId}:${row.type}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        classId: groupClassId,
        className:
          hintClass && groupClassId === hintClass.id
            ? hintClass.name
            : row.class.name,
        subjectId: row.subjectId,
        subjectName: row.subject.name,
        type: row.type,
        questions: [],
      };
      groups.set(key, group);
    }
    const payload = parseQuestionPayload(row.payload);
    group.questions.push({
      id: row.id,
      excerpt: questionExcerpt(payload?.stem ?? "", 120),
      marks: row.marks ?? 1,
    });
  }

  return { ok: true, groups: Array.from(groups.values()), exams };
}

export type AddToPapersTarget = {
  key: string;
  /** An existing paper to append to. */
  paperId?: string | null;
  /** An exam slot whose paper should be created first. */
  slotId?: string | null;
  /** Printed set name for the paper created from the slot. */
  setName?: string | null;
};

export type AddToPapersInput = {
  questionIds: string[];
  targets: AddToPapersTarget[];
  /** The class being browsed; shared questions are filed under it. */
  classId?: string | null;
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
  type: QuestionType;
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

export async function addLibraryQuestionsToPapers(
  input: AddToPapersInput,
): Promise<AddToPapersResult> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: t("Your session expired. Sign in again.") };
  if (!can(tenant, PERMISSIONS.paperCreate) && !can(tenant, PERMISSIONS.paperUpdate)) {
    return {
      ok: false,
      error: t("You do not have permission to add questions to papers."),
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const viewer = tenantViewer(tenant);
  const paperUpdateScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperUpdate,
  );
  const questionScope = resolveQuestionScope(viewer, tenant.membership?.permissions);

  const ids = Array.from(new Set((input.questionIds ?? []).filter(Boolean))).slice(
    0,
    MAX_PAPER_ITEMS,
  );
  if (ids.length === 0) return { ok: false, error: t("Select at least one question.") };

  const questions = await db.question.findMany({
    where: {
      id: { in: ids },
      deletedAt: null,
      AND: [questionVisibilityWhere(viewer, questionScope, tenant.institution.id)],
    },
    select: {
      id: true,
      type: true,
      classId: true,
      subjectId: true,
      classSubjectId: true,
      chapterId: true,
      lessonId: true,
      language: true,
      marks: true,
      payload: true,
      fingerprint: true,
      source: true,
      version: true,
      institutionId: true,
      createdById: true,
      class: { select: { name: true } },
      subject: { select: { name: true } },
    },
  });
  if (questions.length !== ids.length) {
    return { ok: false, error: t("Some selected questions are no longer available.") };
  }

  const hintClass = input.classId
    ? await db.class.findUnique({
        where: { id: input.classId },
        select: { id: true, name: true },
      })
    : null;
  const hintGroup = hintClass ? await curriculumClassIds(hintClass.id) : [];

  const targets = new Map<string, AddToPapersTarget>();
  for (const target of input.targets ?? []) {
    if (target && typeof target.key === "string") targets.set(target.key, target);
  }

  const grouped = new Map<
    string,
    { classId: string; questions: typeof questions }
  >();
  for (const question of questions) {
    const groupClassId =
      hintClass && hintGroup.includes(question.classId)
        ? hintClass.id
        : question.classId;
    const key = `${groupClassId}:${question.subjectId}:${question.type}`;
    const group = grouped.get(key) ?? { classId: groupClassId, questions: [] };
    group.questions.push(question);
    grouped.set(key, group);
  }

  const examScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examView,
  );

  const results: AddedPaper[] = [];
  const skippedGroups: SkippedGroup[] = [];

  for (const [key, group] of grouped) {
    const groupQuestions = group.questions;
    const groupClassId = group.classId;
    const first = groupQuestions[0];
    const classLabel =
      hintClass && groupClassId === hintClass.id
        ? hintClass.name
        : first.class.name;
    const target = targets.get(key);

    // A group with no target is outside the chosen exam: leave it out and say
    // so, rather than failing the whole selection.
    if (!target || (!target.paperId && !target.slotId)) {
      skippedGroups.push({
        className: classLabel,
        subjectName: first.subject.name,
        type: first.type,
        count: groupQuestions.length,
      });
      continue;
    }

    let paperId = target.paperId ?? null;
    let createdPaperId: string | null = null;
    let paperTitle = "";
    let paperSetName: string | null = null;

    if (paperId) {
      const paper = await db.paper.findFirst({
        where: {
          id: paperId,
          institutionId: tenant.institution.id,
          deletedAt: null,
          classId: groupClassId,
          subjectId: first.subjectId,
          paperType: first.type,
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
          classId: groupClassId,
          subjectId: first.subjectId,
          paperType: first.type,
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
        userId: tenant.user.id,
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
      subjectName: first.subject.name,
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
      metadata: { added: outcome.added, skipped: outcome.skipped, surface: "library" },
    });
  }

  revalidatePath("/library");
  revalidatePath("/papers");
  revalidatePath("/exams");

  return {
    ok: true,
    added: results.reduce((sum, row) => sum + row.added, 0),
    skipped: results.reduce((sum, row) => sum + row.skipped, 0),
    papers: results,
    skippedGroups,
  };
}

async function appendQuestionsToPaper(input: {
  paperId: string;
  questions: {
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
  }[];
  userId: string;
}): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
  const t = await getT();
  const paper = await db.paper.findFirst({
    where: { id: input.paperId, deletedAt: null },
    select: {
      id: true,
      status: true,
      totalMarks: true,
      items: {
        orderBy: { position: "desc" },
        select: { questionId: true, marks: true, position: true },
      },
    },
  });
  if (!paper) return { ok: false, error: t("That paper is unavailable.") };

  const existingIds = new Set(paper.items.map((item) => item.questionId));
  const fresh = input.questions.filter((question) => !existingIds.has(question.id));
  const skipped = input.questions.length - fresh.length;

  const room = MAX_PAPER_ITEMS - paper.items.length;
  if (fresh.length > room) {
    return {
      ok: false,
      error: t(
        '"{paper}" can hold {max} questions; only {room} more will fit.',
        {
          paper: paper.id,
          max: MAX_PAPER_ITEMS,
          room: Math.max(room, 0),
        },
      ),
    };
  }
  if (fresh.length === 0) return { ok: true, added: 0, skipped };

  const lastPosition = paper.items.length
    ? Math.max(...paper.items.map((item) => item.position))
    : -1;

  const snapshots: { question: (typeof fresh)[number]; snapshot: PaperQuestionSnapshot; marks: number }[] = [];
  for (const question of fresh) {
    const snapshot = buildQuestionSnapshot(question);
    if (!snapshot) {
      return {
        ok: false,
        error: t("One of the selected questions could not be read."),
      };
    }
    snapshots.push({
      question,
      snapshot,
      marks: question.marks && question.marks > 0 ? question.marks : 1,
    });
  }

  const totalMarks =
    paper.items.reduce((sum, item) => sum + (item.marks ?? 0), 0) +
    snapshots.reduce((sum, item) => sum + item.marks, 0);

  const nextStatus: PaperStatus =
    paper.status === "COMPLETE" ? "COMPLETE" : "IN_PROGRESS";

  await db.$transaction(
    async (tx) => {
      await tx.paperItem.createMany({
        data: snapshots.map((item, index) => ({
          paperId: input.paperId,
          questionId: item.question.id,
          position: lastPosition + 1 + index,
          marks: item.marks,
          snapshot: item.snapshot as unknown as Prisma.InputJsonValue,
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

  return { ok: true, added: snapshots.length, skipped };
}
