"use server";

import type {
  PaperStatus,
  Prisma,
  QuestionDifficulty,
  QuestionType,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { canAccessExam, resolveExamScope } from "@/lib/exam-access";
import { canAccessPaper, resolvePaperScope, resolveQuestionScope } from "@/lib/paper-access";
import { buildQuestionSnapshot, questionVisibilityWhere } from "@/lib/paper-queries";
import type { PaperQuestionSnapshot } from "@/lib/paper-types";
import { MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";
import { questionCapacity } from "@/lib/quota";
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
  status: PaperStatus;
  itemCount: number;
  alreadyInPaper: number;
};

export type LibraryTargetGroup = {
  key: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  type: QuestionType;
  questions: { id: string; excerpt: string; marks: number }[];
  papers: LibraryPaperTarget[];
};

export type LibraryTargetsResult =
  | {
      ok: true;
      groups: LibraryTargetGroup[];
      exams: { id: string; name: string }[];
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

  const [papers, exams] = await Promise.all([
    db.paper.findMany({
      where: {
        institutionId: tenant.institution.id,
        deletedAt: null,
        status: { not: "FINALIZED" },
        classId: { in: classIds },
        subjectId: { in: subjectIds },
      },
      orderBy: [{ updatedAt: "desc" }],
      select: {
        id: true,
        classId: true,
        subjectId: true,
        paperType: true,
        title: true,
        status: true,
        _count: { select: { items: true } },
        items: { where: { questionId: { in: ids } }, select: { questionId: true } },
      },
    }),
    db.exam.findMany({
      where: { institutionId: tenant.institution.id, deletedAt: null, status: { not: "ARCHIVED" } },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      select: { id: true, name: true },
    }),
  ]);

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
        papers: [],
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

  for (const group of groups.values()) {
    group.papers = papers
      .filter(
        (paper) =>
          paper.classId === group.classId &&
          paper.subjectId === group.subjectId &&
          paper.paperType === group.type,
      )
      .map((paper) => ({
        id: paper.id,
        title: paper.title,
        status: paper.status,
        itemCount: paper._count.items,
        alreadyInPaper: paper.items.length,
      }));
  }

  return { ok: true, groups: Array.from(groups.values()), exams };
}

export type AddToPapersTarget = {
  key: string;
  paperId?: string | null;
  createTitle?: string;
  examId?: string | null;
};

export type AddToPapersInput = {
  questionIds: string[];
  targets: AddToPapersTarget[];
  /** The class being browsed; shared questions are filed under it. */
  classId?: string | null;
};

export type AddToPapersResult =
  | {
      ok: true;
      added: number;
      skipped: number;
      papers: { paperId: string; title: string; added: number; skipped: number }[];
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

  const results: { paperId: string; title: string; added: number; skipped: number }[] = [];

  for (const [key, group] of grouped) {
    const groupQuestions = group.questions;
    const groupClassId = group.classId;
    const target = targets.get(key);
    if (!target) {
      return { ok: false, error: t("Choose a paper for every group of questions.") };
    }
    const first = groupQuestions[0];
    const classLabel =
      hintClass && groupClassId === hintClass.id
        ? hintClass.name
        : first.class.name;

    let paperId = target.paperId ?? null;
    let paperTitle = "";

    if (paperId) {
      const paper = await db.paper.findFirst({
        where: {
          id: paperId,
          institutionId: tenant.institution.id,
          deletedAt: null,
          classId: groupClassId,
          subjectId: first.subjectId,
          paperType: first.type,
        },
        select: {
          id: true,
          title: true,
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
    } else {
      if (!can(tenant, PERMISSIONS.paperCreate)) {
        return { ok: false, error: t("You do not have permission to create papers.") };
      }
      const requestedTitle =
        typeof target.createTitle === "string" ? target.createTitle.trim() : "";
      const title =
        requestedTitle.slice(0, 160) ||
        `${classLabel} ${first.subject.name} — ${first.type}`;

      let examId: string | null = null;
      if (target.examId) {
        const exam = await db.exam.findFirst({
          where: {
            id: target.examId,
            institutionId: tenant.institution.id,
            deletedAt: null,
          },
          select: {
            id: true,
            institutionId: true,
            createdById: true,
            slots: { select: { classId: true, subjectId: true } },
          },
        });
        if (!exam || !canAccessExam(viewer, examScope, exam)) {
          return { ok: false, error: t("That exam is unavailable.") };
        }
        examId = exam.id;
      }

      const created = await db.paper.create({
        data: {
          institutionId: tenant.institution.id,
          examId,
          classId: groupClassId,
          subjectId: first.subjectId,
          title,
          paperType: first.type,
          status: "DRAFT",
          totalMarks: 0,
          createdById: tenant.user.id,
        },
        select: { id: true, title: true },
      });
      paperId = created.id;
      paperTitle = created.title;
    }

    const outcome = await appendQuestionsToPaper({
      paperId,
      questions: groupQuestions,
      userId: tenant.user.id,
    });
    if (!outcome.ok) return { ok: false, error: t.text(outcome.error) };

    results.push({
      paperId,
      title: paperTitle,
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

  await db.$transaction(async (tx) => {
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
  });

  return { ok: true, added: snapshots.length, skipped };
}
