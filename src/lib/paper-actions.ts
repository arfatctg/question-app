"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { canAccessExam, examScopeWhere, resolveExamScope, type ExamViewer } from "@/lib/exam-access";
import type { ActionState } from "@/lib/form-state";
import {
  canAccessPaper,
  resolvePaperScope,
  resolveQuestionScope,
  type PaperPermissionKey,
} from "@/lib/paper-access";
import { buildQuestionSnapshot, questionVisibilityWhere } from "@/lib/paper-queries";
import {
  clampItemMarks,
  findDuplicateQuestionIds,
  MAX_PAPER_ITEMS,
} from "@/lib/paper-utils";
import {
  parsePaperSnapshot,
  parseVersionSnapshot,
  type PaperAutosavePayload,
  type PaperAutosaveResult,
  type PaperBuilderItem,
  type PaperQuestionSnapshot,
  type PaperVersionSnapshot,
} from "@/lib/paper-types";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";
import { paperCapacity, questionCapacity } from "@/lib/quota";
import {
  buildSearchText,
  parseQuestionPayload,
  validateQuestionDraft,
  type QuestionDraft,
  type QuestionDraftPart,
} from "@/lib/questions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { requireWriteAccess } from "@/lib/subscription-access";
import { can, getTenantContext, type TenantContext } from "@/lib/tenant";

const paperSelect = {
  id: true,
  institutionId: true,
  examId: true,
  slotId: true,
  classId: true,
  subjectId: true,
  title: true,
  paperType: true,
  status: true,
  totalMarks: true,
  durationMin: true,
  instructions: true,
  createdById: true,
  exam: { select: { id: true, name: true, assigneeId: true, createdById: true } },
} satisfies Prisma.PaperSelect;

type PaperRow = Prisma.PaperGetPayload<{ select: typeof paperSelect }>;

type PaperSession = {
  tenant: TenantContext;
  viewer: ExamViewer;
  paper: PaperRow;
};

async function openPaper(
  paperId: string,
  key: PaperPermissionKey,
  allowFinalized = true,
): Promise<{ ok: true; session: PaperSession } | { ok: false; error: string }> {
  const tenant = await getTenantContext();
  if (!tenant) {
    return { ok: false, error: "Your session expired. Sign in again." };
  }
  const viewer: ExamViewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
  const scope = resolvePaperScope(viewer, tenant.membership?.permissions, key);
  const paper = await db.paper.findFirst({
    where: {
      id: paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: paperSelect,
  });
  if (!paper || !canAccessPaper(viewer, scope, paper)) {
    return { ok: false, error: "This paper is unavailable." };
  }
  if (!allowFinalized && paper.status === "FINALIZED") {
    return {
      ok: false,
      error: "This paper is finalised. Create a new paper to make changes.",
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };
  return { ok: true, session: { tenant, viewer, paper } };
}

export async function createPaperFromSlot(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await getTenantContext();
  if (!tenant) redirect("/login?callbackUrl=/create");
  if (!can(tenant, PERMISSIONS.paperCreate)) {
    return { error: "You do not have permission to create papers." };
  }

  const slotId = String(formData.get("slotId") ?? "").trim();
  if (!slotId) return { error: "Choose a paper slot first." };

  const viewer: ExamViewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
  const examScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examView,
  );

  const slot = await db.examSlot.findFirst({
    where: {
      id: slotId,
      exam: {
        institutionId: tenant.institution.id,
        deletedAt: null,
        ...examScopeWhere(viewer, examScope),
      },
    },
    select: {
      id: true,
      paperType: true,
      classId: true,
      subjectId: true,
      class: { select: { name: true } },
      subject: { select: { name: true } },
      exam: {
        select: {
          id: true,
          name: true,
          institutionId: true,
          deletedAt: true,
          createdById: true,
          assigneeId: true,
        },
      },
    },
  });

  if (!slot || !canAccessExam(viewer, examScope, slot.exam)) {
    return { error: "That paper slot is unavailable." };
  }

  const existing = await db.paper.findFirst({
    where: {
      institutionId: tenant.institution.id,
      slotId: slot.id,
      deletedAt: null,
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (existing) redirect(`/papers/${existing.id}/edit`);

  const capacity = await paperCapacity(tenant.institution.id);
  if (!capacity.ok) return { error: capacity.error };

  const paper = await db.paper.create({
    data: {
      institutionId: tenant.institution.id,
      examId: slot.exam.id,
      slotId: slot.id,
      classId: slot.classId,
      subjectId: slot.subjectId,
      paperType: slot.paperType,
      title: `${slot.class.name} ${slot.subject.name} — ${slot.paperType}`,
      status: "DRAFT",
      totalMarks: 0,
      createdById: tenant.user.id,
    },
    select: { id: true },
  });

  await recordAudit({
    action: "paper.created",
    entityType: "Paper",
    entityId: paper.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { slotId: slot.id, examId: slot.exam.id },
  });

  revalidatePath("/papers");
  revalidatePath("/exams");
  revalidatePath("/create");
  redirect(`/papers/${paper.id}/edit`);
}

export async function autosavePaper(
  paperId: string,
  payload: PaperAutosavePayload,
): Promise<PaperAutosaveResult> {
  const access = await openPaper(paperId, PERMISSIONS.paperUpdate, false);
  if (!access.ok) return { ok: false, error: access.error };
  const { tenant, viewer, paper } = access.session;

  const requested: { questionId: string; marks: number }[] = [];
  const seen = new Set<string>();
  const incomingItems = Array.isArray(payload?.items) ? payload.items : [];
  for (const entry of incomingItems.slice(0, MAX_PAPER_ITEMS)) {
    const questionId = typeof entry?.questionId === "string" ? entry.questionId : "";
    if (!questionId || seen.has(questionId)) continue;
    seen.add(questionId);
    requested.push({ questionId, marks: clampItemMarks(entry.marks) });
  }

  const existingItems = await db.paperItem.findMany({
    where: { paperId: paper.id },
    select: { questionId: true, snapshot: true },
  });
  const existingSnapshots = new Map<string, PaperQuestionSnapshot>();
  for (const item of existingItems) {
    const snapshot = parsePaperSnapshot(item.snapshot);
    if (snapshot) existingSnapshots.set(item.questionId, snapshot);
  }

  const missingFromPaper = requested.filter(
    (item) => !existingSnapshots.has(item.questionId),
  );
  const questionScope = resolveQuestionScope(viewer, tenant.membership?.permissions);

  let snapshots = existingSnapshots;
  if (missingFromPaper.length > 0) {
    const rows = await db.question.findMany({
      where: {
        id: { in: missingFromPaper.map((item) => item.questionId) },
        deletedAt: null,
        AND: [
          questionVisibilityWhere(
            viewer,
            questionScope,
            tenant.institution.id,
          ),
        ],
      },
      select: {
        id: true,
        type: true,
        language: true,
        marks: true,
        payload: true,
        fingerprint: true,
        source: true,
        version: true,
        classId: true,
        subjectId: true,
        classSubjectId: true,
        chapterId: true,
        lessonId: true,
        institutionId: true,
        createdById: true,
      },
    });
    if (rows.length !== missingFromPaper.length) {
      return {
        ok: false,
        error: "Some selected questions are no longer available to you.",
      };
    }
    snapshots = new Map(existingSnapshots);
    for (const row of rows) {
      const snapshot = buildQuestionSnapshot(row);
      if (snapshot) snapshots.set(row.id, snapshot);
    }
  }

  const items: PaperBuilderItem[] = [];
  for (const item of requested) {
    const snapshot = snapshots.get(item.questionId);
    if (!snapshot) continue;
    items.push({ questionId: item.questionId, marks: item.marks, snapshot });
  }

  const totalMarks = items.reduce((sum, item) => sum + item.marks, 0);
  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim().slice(0, 160)
      : paper.title;
  const instructions =
    typeof payload.instructions === "string" && payload.instructions.trim()
      ? payload.instructions.trim().slice(0, 4000)
      : null;
  const durationMin =
    typeof payload.durationMin === "number" &&
    Number.isFinite(payload.durationMin) &&
    payload.durationMin >= 1
      ? Math.min(600, Math.round(payload.durationMin))
      : null;

  const nextStatus =
    items.length === 0
      ? "DRAFT"
      : paper.status === "COMPLETE"
        ? "COMPLETE"
        : paper.status === "FINALIZED"
          ? "FINALIZED"
          : "IN_PROGRESS";

  await db.$transaction(async (tx) => {
    await tx.paperItem.deleteMany({ where: { paperId: paper.id } });
    if (items.length > 0) {
      await tx.paperItem.createMany({
        data: items.map((item, index) => ({
          paperId: paper.id,
          questionId: item.questionId,
          position: index,
          marks: item.marks,
          snapshot: item.snapshot as unknown as Prisma.InputJsonValue,
        })),
      });
    }
    await tx.paper.update({
      where: { id: paper.id },
      data: {
        title,
        instructions,
        durationMin,
        totalMarks,
        status: nextStatus,
      },
    });
  });

  return {
    ok: true,
    savedAt: new Date().toISOString(),
    count: items.length,
    totalMarks,
    duplicateQuestionIds: findDuplicateQuestionIds(items),
  };
}

type FinalizeResult =
  | { ok: true; version: number; duplicates: number }
  | { ok: false; error: string };

export async function finalizePaper(input: {
  paperId: string;
  reason?: string;
}): Promise<FinalizeResult> {
  const access = await openPaper(input.paperId, PERMISSIONS.paperFinalize, false);
  if (!access.ok) return { ok: false, error: access.error };
  const { tenant, viewer, paper } = access.session;

  if (!canAccessPaper(viewer, resolvePaperScope(viewer, tenant.membership?.permissions, PERMISSIONS.paperUpdate), paper)) {
    return { ok: false, error: "You cannot finalise this paper." };
  }

  const [items, meta] = await Promise.all([
    db.paperItem.findMany({
      where: { paperId: paper.id },
      orderBy: { position: "asc" },
      select: {
        questionId: true,
        marks: true,
        snapshot: true,
        question: {
          select: {
            id: true,
            type: true,
            language: true,
            marks: true,
            payload: true,
            fingerprint: true,
            source: true,
            version: true,
            classId: true,
            subjectId: true,
            classSubjectId: true,
            chapterId: true,
            lessonId: true,
            institutionId: true,
            createdById: true,
          },
        },
      },
    }),
    db.paper.findUniqueOrThrow({
      where: { id: paper.id },
      select: {
        class: { select: { name: true } },
        subject: { select: { name: true } },
        exam: { select: { name: true } },
      },
    }),
  ]);

  if (items.length === 0) {
    return { ok: false, error: "Add at least one question before finalising." };
  }

  const builderItems: PaperBuilderItem[] = [];
  for (const item of items) {
    const snapshot =
      parsePaperSnapshot(item.snapshot) ??
      buildQuestionSnapshot(item.question);
    if (!snapshot) continue;
    builderItems.push({
      questionId: item.questionId,
      marks: clampItemMarks(item.marks),
      snapshot,
    });
  }

  if (builderItems.length === 0) {
    return { ok: false, error: "The paper's questions could not be read." };
  }

  const totalMarks = builderItems.reduce((sum, item) => sum + item.marks, 0);
  const snapshot: PaperVersionSnapshot = {
    paper: {
      title: paper.title,
      paperType: paper.paperType,
      className: meta.class.name,
      subjectName: meta.subject.name,
      examName: meta.exam?.name ?? null,
      totalMarks,
      durationMin: paper.durationMin,
      instructions: paper.instructions,
    },
    items: builderItems,
    savedAt: new Date().toISOString(),
  };
  const duplicates = findDuplicateQuestionIds(builderItems).length;

  const last = await db.paperVersion.findFirst({
    where: { paperId: paper.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const version = (last?.version ?? 0) + 1;

  await db.$transaction([
    db.paperVersion.create({
      data: {
        paperId: paper.id,
        version,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        reason: input.reason?.trim().slice(0, 300) || null,
        createdById: tenant.user.id,
      },
    }),
    db.paper.update({
      where: { id: paper.id },
      data: {
        status: "FINALIZED",
        totalMarks,
        finalizedAt: new Date(),
        finalizedById: tenant.user.id,
      },
    }),
  ]);

  await recordAudit({
    action: "paper.finalized",
    entityType: "Paper",
    entityId: paper.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { version, count: builderItems.length, totalMarks, duplicates },
  });

  revalidatePath("/papers");
  revalidatePath(`/papers/${paper.id}/edit`);
  revalidatePath("/exams");
  if (paper.examId) revalidatePath(`/exams/${paper.examId}`);

  return { ok: true, version, duplicates };
}

export async function deletePaper(
  paperId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const access = await openPaper(paperId, PERMISSIONS.paperDelete);
  if (!access.ok) return { ok: false, error: access.error };
  const { tenant, paper } = access.session;

  await db.paper.update({
    where: { id: paper.id },
    data: { deletedAt: new Date() },
  });

  await recordAudit({
    action: "paper.deleted",
    entityType: "Paper",
    entityId: paper.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
  });

  revalidatePath("/papers");
  revalidatePath("/exams");
  if (paper.examId) revalidatePath(`/exams/${paper.examId}`);
  return { ok: true };
}

type ForkResult =
  | {
      ok: true;
      questionId: string;
      existed: boolean;
      snapshot: PaperQuestionSnapshot;
    }
  | { ok: false; error: string };

export async function forkQuestionToInstitution(
  questionId: string,
): Promise<ForkResult> {
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: "Your session expired. Sign in again." };
  if (!can(tenant, PERMISSIONS.questionCreate)) {
    return { ok: false, error: "You do not have permission to copy questions." };
  }

  const source = await db.question.findFirst({
    where: {
      id: questionId,
      institutionId: null,
      status: "PUBLISHED",
      deletedAt: null,
    },
    select: {
      id: true,
      classId: true,
      subjectId: true,
      classSubjectId: true,
      chapterId: true,
      lessonId: true,
      type: true,
      language: true,
      marks: true,
      payload: true,
      fingerprint: true,
      source: true,
    },
  });
  if (!source) {
    return { ok: false, error: "That global question is unavailable." };
  }

  const existing = await db.question.findFirst({
    where: {
      institutionId: tenant.institution.id,
      originQuestionId: source.id,
      deletedAt: null,
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      type: true,
      language: true,
      marks: true,
      payload: true,
      fingerprint: true,
      source: true,
      version: true,
      classId: true,
      subjectId: true,
      classSubjectId: true,
      chapterId: true,
      lessonId: true,
      institutionId: true,
      createdById: true,
    },
  });
  if (existing) {
    const snapshot = buildQuestionSnapshot(existing);
    if (!snapshot) {
      return { ok: false, error: "That saved copy could not be read." };
    }
    return { ok: true, questionId: existing.id, existed: true, snapshot };
  }

  const payload = parseQuestionPayload(source.payload);
  if (!payload) {
    return { ok: false, error: "That question's content could not be read." };
  }

  const capacity = await questionCapacity(tenant.institution.id);
  if (!capacity.ok) return { ok: false, error: capacity.error };

  const copy = await db.question.create({
    data: {
      institutionId: tenant.institution.id,
      classId: source.classId,
      subjectId: source.subjectId,
      classSubjectId: source.classSubjectId,
      chapterId: source.chapterId,
      lessonId: source.lessonId,
      type: source.type,
      status: "PUBLISHED",
      language: source.language,
      marks: source.marks,
      payload: source.payload as Prisma.InputJsonValue,
      searchText: buildSearchText(source.type, payload),
      fingerprint: buildFingerprint(source.type, payload),
      source: source.source ?? "Global bank copy",
      originQuestionId: source.id,
      createdById: tenant.user.id,
    },
    select: {
      id: true,
      type: true,
      language: true,
      marks: true,
      payload: true,
      fingerprint: true,
      source: true,
      version: true,
      classId: true,
      subjectId: true,
      classSubjectId: true,
      chapterId: true,
      lessonId: true,
      institutionId: true,
      createdById: true,
    },
  });

  await recordAudit({
    action: "question.forked",
    entityType: "Question",
    entityId: copy.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { originQuestionId: source.id },
  });

  revalidatePath("/library");
  revalidatePath("/papers");
  const snapshot = buildQuestionSnapshot(copy);
  if (!snapshot) {
    return { ok: false, error: "The copy was saved but could not be read." };
  }
  return { ok: true, questionId: copy.id, existed: false, snapshot };
}

export type InstitutionQuestionInput = {
  questionId: string;
  language: "BN" | "EN" | "MIXED";
  stem: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  parts: QuestionDraftPart[];
  marks: number | null;
  source: string;
};

type SaveQuestionResult =
  | {
      ok: true;
      payload: ReturnType<typeof parseQuestionPayload>;
      marks: number | null;
      language: "BN" | "EN" | "MIXED";
      version: number;
      fingerprint: string;
    }
  | { ok: false; error: string };

export async function saveInstitutionQuestion(
  input: InstitutionQuestionInput,
): Promise<SaveQuestionResult> {
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: "Your session expired. Sign in again." };

  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const scope = tenant.user.isPlatformAdmin
    ? "ALL"
    : permissionScope(tenant.membership?.permissions, PERMISSIONS.questionUpdate);
  if (!scope) {
    return { ok: false, error: "You do not have permission to edit questions." };
  }

  const question = await db.question.findFirst({
    where: {
      id: input.questionId,
      institutionId: tenant.institution.id,
      deletedAt: null,
      ...(scope === "ALL" ? {} : { createdById: tenant.user.id }),
    },
    select: {
      id: true,
      type: true,
      version: true,
      marks: true,
      language: true,
    },
  });
  if (!question) {
    return { ok: false, error: "Only your institution's own questions can be edited." };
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
  if (!validation.ok) return { ok: false, error: validation.error };

  const updated = await db.question.update({
    where: { id: question.id },
    data: {
      language: input.language,
      payload: validation.payload as unknown as Prisma.InputJsonValue,
      marks: validation.marks,
      searchText: validation.searchText,
      fingerprint: buildFingerprint(question.type, validation.payload),
      source: input.source.trim().slice(0, 200) || null,
      version: { increment: 1 },
    },
    select: {
      version: true,
      marks: true,
      language: true,
      payload: true,
      fingerprint: true,
    },
  });

  await recordAudit({
    action: "question.updated",
    entityType: "Question",
    entityId: question.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { version: updated.version },
  });

  revalidatePath("/library");
  return {
    ok: true,
    payload: parseQuestionPayload(updated.payload),
    marks: updated.marks,
    language: updated.language,
    version: updated.version,
    fingerprint: updated.fingerprint ?? "",
  };
}

type VersionResult =
  | { ok: true; snapshot: PaperVersionSnapshot }
  | { ok: false; error: string };

export async function loadPaperVersion(versionId: string): Promise<VersionResult> {
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: "Your session expired. Sign in again." };

  const viewer: ExamViewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
  const scope = resolvePaperScope(viewer, tenant.membership?.permissions, PERMISSIONS.paperView);

  const version = await db.paperVersion.findFirst({
    where: {
      id: versionId,
      paper: { institutionId: tenant.institution.id, deletedAt: null },
    },
    select: {
      snapshot: true,
      paper: {
        select: {
          institutionId: true,
          createdById: true,
          exam: { select: { assigneeId: true, createdById: true } },
        },
      },
    },
  });

  if (!version || !canAccessPaper(viewer, scope, version.paper)) {
    return { ok: false, error: "That version is unavailable." };
  }

  const snapshot = parseVersionSnapshot(version.snapshot);
  if (!snapshot) return { ok: false, error: "That version could not be read." };
  return { ok: true, snapshot };
}
