"use server";

import type { Prisma, QuestionDifficulty } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { resolveQuestionScope } from "@/lib/paper-access";
import { questionVisibilityWhere } from "@/lib/paper-queries";
import { MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";
import { questionCapacity } from "@/lib/quota";
import {
  parseQuestionPayload,
  payloadExcerpt,
  validateQuestionDraft,
  type MatchingColumns,
  type QuestionDraft,
  type QuestionDraftPart,
  type SentenceOrder,
  type TableCompletion,
} from "@/lib/questions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { SHAPE_STORAGE_TYPE } from "@/lib/group-kinds";
import { sectionTypesForClassSubject } from "@/lib/section-types";
import { requireWriteAccess } from "@/lib/subscription-access";
import { curriculumClassIds } from "@/lib/taxonomy-alias";
import { can, getTenantContext, tenantViewer } from "@/lib/tenant";
import {
  loadExamPaperTargets,
  placeQuestionsInPapers,
  type AddedPaper,
  type AddToPapersResult,
  type AddToPapersTarget,
  type ExamSlotTarget,
  type ExamTarget,
  type PaperTarget,
  type PaperTargetsResult,
  type SkippedGroup,
  type TargetGroup,
} from "@/lib/paper-targets";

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
  questionTypeKey?: string | null;
  passage?: string;
  gapAnswers?: string[];
  tableCompletion?: TableCompletion;
  matchingColumns?: MatchingColumns;
  sentenceOrder?: SentenceOrder;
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
      questionTypeKey: string | null;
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
      questionTypeKey: true,
      status: true,
      createdById: true,
      ...taxonomyFields,
      ...mediaLinks,
    },
  });
  if (!question) {
    return { ok: false, error: t("That question is no longer available.") };
  }
  if (question.type === "GROUP") {
    return {
      ok: false,
      error: t("That question can only be edited inside its paper."),
    };
  }

  const isGlobal = question.institutionId === null;
  if (
    !isGlobal &&
    opened.scope !== "ALL" &&
    question.createdById !== tenant.user.id
  ) {
    return { ok: false, error: t("You can only edit questions you created.") };
  }

  let nextQuestionTypeKey = question.questionTypeKey;
  if (input.questionTypeKey !== undefined) {
    const requested = input.questionTypeKey?.trim() || null;
    if (!requested) {
      nextQuestionTypeKey = null;
    } else {
      const offered = await sectionTypesForClassSubject(
        question.classId,
        question.subjectId,
      );
      const matched = offered.find(
        (type) =>
          type.key === requested &&
          SHAPE_STORAGE_TYPE[type.shape] === question.type,
      );
      if (matched) nextQuestionTypeKey = matched.key;
    }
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
    passage: input.passage,
    gapAnswers: input.gapAnswers,
    tableCompletion: input.tableCompletion,
    matchingColumns: input.matchingColumns,
    sentenceOrder: input.sentenceOrder,
    questionTypeKey: nextQuestionTypeKey,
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
        questionTypeKey: nextQuestionTypeKey,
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
      questionTypeKey: nextQuestionTypeKey,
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
        questionTypeKey: nextQuestionTypeKey,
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
      questionTypeKey: nextQuestionTypeKey,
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
      questionTypeKey: nextQuestionTypeKey,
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
    questionTypeKey: nextQuestionTypeKey,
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

export type LibraryPaperTarget = PaperTarget;
export type LibraryExamSlotTarget = ExamSlotTarget;
export type LibraryExamTarget = ExamTarget;
export type LibraryTargetGroup = TargetGroup;
export type LibraryTargetsResult = PaperTargetsResult;
export type {
  AddToPapersTarget,
  AddedPaper,
  SkippedGroup,
  AddToPapersResult,
};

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

  const exams = await loadExamPaperTargets({
    tenant,
    classIds,
    subjectIds,
    questionIds: ids,
  });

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
      excerpt: payload ? payloadExcerpt(payload, 120) : "",
      marks: row.marks ?? 1,
    });
  }

  return { ok: true, groups: Array.from(groups.values()), exams };
}

export type AddToPapersInput = {
  questionIds: string[];
  targets: AddToPapersTarget[];
  /** The class being browsed; shared questions are filed under it. */
  classId?: string | null;
};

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

  const result = await placeQuestionsInPapers({
    tenant,
    questions: questions.map((question) => ({
      ...question,
      className: question.class.name,
      subjectName: question.subject.name,
    })),
    targets: input.targets ?? [],
    hintClass,
    hintGroup,
    surface: "library",
  });
  if (!result.ok) return result;

  revalidatePath("/library");
  revalidatePath("/papers");
  revalidatePath("/exams");

  return result;
}

