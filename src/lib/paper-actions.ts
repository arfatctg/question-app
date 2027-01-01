"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";
import { SHAPE_STORAGE_TYPE } from "@/lib/group-kinds";
import { canAccessExam, examScopeWhere, resolveExamScope, type ExamViewer } from "@/lib/exam-access";
import type { ActionState } from "@/lib/form-state";
import {
  canAccessPaper,
  resolvePaperScope,
  resolveQuestionScope,
  type PaperPermissionKey,
} from "@/lib/paper-access";
import {
  activeMcqGroupKey,
  effectivePaperMarks,
  groupPaperItems,
  isGroupBlock,
  isPartGroup,
  resolvedPaperGroupKey,
  resolveTypeLabel,
  sectionRowsFromGroups,
} from "@/lib/paper-groups";
import {
  buildQuestionSnapshot,
  questionVisibilityWhere,
  toBuilderItems,
  withQuestionTypeKeys,
} from "@/lib/paper-queries";
import {
  clampItemMarks,
  findDuplicateQuestionIds,
  MAX_PAPER_ITEMS,
} from "@/lib/paper-utils";
import {
  parseEditDraft,
  parsePaperSectionRows,
  parsePaperSnapshot,
  parseVersionSnapshot,
  type PaperAutosavePayload,
  type PaperAutosaveResult,
  type PaperBuilderItem,
  type PaperGroupSection,
  type PaperItemEdit,
  type PaperQuestionSnapshot,
  type PaperSectionTitle,
  type PaperVersionSnapshot,
} from "@/lib/paper-types";
import { PERMISSIONS, permissionScope } from "@/lib/permissions";
import { consumePaperCredit, paperCapacity, questionCapacity } from "@/lib/quota";
import {
  buildSearchText,
  parseQuestionPayload,
  validateQuestionDraft,
  type MatchingColumns,
  type QuestionDraft,
  type QuestionDraftPart,
  type SentenceOrder,
  type TableCompletion,
} from "@/lib/questions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  defaultQuestionTypeForShape,
  sectionTypesForClassSubject,
} from "@/lib/section-types";
import { requireWriteAccess } from "@/lib/subscription-access";
import { curriculumClassIds } from "@/lib/taxonomy-alias";
import { can, getTenantContext, type TenantContext, tenantViewer } from "@/lib/tenant";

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
  setName: true,
  setNameBn: true,
  exam: { select: { id: true, name: true } },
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
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) {
    return { ok: false, error: t("Your session expired. Sign in again.") };
  }
  const viewer = tenantViewer(tenant);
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
    return { ok: false, error: t("This paper is unavailable.") };
  }
  if (!allowFinalized && paper.status === "FINALIZED") {
    return {
      ok: false,
      error: t("This paper is finalised. Create a new paper to make changes."),
    };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };
  return { ok: true, session: { tenant, viewer, paper } };
}

export async function createPaperFromSlot(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) redirect("/login?callbackUrl=/create");
  if (!can(tenant, PERMISSIONS.paperCreate)) {
    return { error: t("You do not have permission to create papers.") };
  }

  const slotId = String(formData.get("slotId") ?? "").trim();
  if (!slotId) return { error: t("Choose a paper slot first.") };

  const viewer = tenantViewer(tenant);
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
          slots: { select: { classId: true, subjectId: true } },
        },
      },
    },
  });

  if (!slot || !canAccessExam(viewer, examScope, slot.exam)) {
    return { error: t("That paper slot is unavailable.") };
  }

  const setName = String(formData.get("setName") ?? "").trim().slice(0, 40);
  const setNameBn = String(formData.get("setNameBn") ?? "").trim().slice(0, 40);

  const capacity = await paperCapacity(tenant.institution.id, 1, {
    classId: slot.classId,
    subjectId: slot.subjectId,
  });
  if (!capacity.ok) return { error: t.text(capacity.error) };

  // A single paper for the slot needs no set name; only print one when given.
  const label = setName || setNameBn;
  const title = `${slot.class.name} ${slot.subject.name} — ${slot.paperType}`;
  const paper = await db.paper.create({
    data: {
      institutionId: tenant.institution.id,
      examId: slot.exam.id,
      slotId: slot.id,
      classId: slot.classId,
      subjectId: slot.subjectId,
      paperType: slot.paperType,
      setName: setName || null,
      setNameBn: setNameBn || null,
      title: label ? `${title} · ${label}` : title,
      status: "DRAFT",
      totalMarks: 0,
      createdById: tenant.user.id,
    },
    select: { id: true },
  });

  if (capacity.usesCredit) {
    await consumePaperCredit(tenant.institution.id);
  }

  await recordAudit({
    action: "paper.created",
    entityType: "Paper",
    entityId: paper.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { slotId: slot.id, examId: slot.exam.id, setName: label || null },
  });

  revalidatePath("/papers");
  revalidatePath("/exams");
  revalidatePath("/create");
  redirect(`/papers/${paper.id}/edit`);
}

export async function createStandalonePaper(input: {
  classId: string;
  subjectId: string;
  paperType: "CQ" | "MCQ" | "MIXED";
  setName?: string;
  title?: string;
}): Promise<{ ok: true; paperId: string } | { error: string }> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) redirect("/login?callbackUrl=/papers");
  if (!can(tenant, PERMISSIONS.paperCreate)) {
    return { error: t("You do not have permission to create papers.") };
  }

  const classId = String(input.classId ?? "").trim();
  const subjectId = String(input.subjectId ?? "").trim();
  if (!classId || !subjectId) {
    return { error: t("Class and subject are required.") };
  }

  const cls = await db.class.findFirst({
    where: { id: classId, isActive: true },
    select: { id: true, name: true, level: true },
  });
  if (!cls) return { error: t("Class not found.") };

  const ownerClassId = await curriculumOwnerClassId(cls.id);
  const classSubject = await db.classSubject.findFirst({
    where: {
      classId: ownerClassId,
      subjectId,
      isActive: true,
      subject: { isActive: true },
    },
    select: { subject: { select: { id: true, name: true } } },
  });
  const subject = classSubject?.subject;
  if (!subject) return { error: t("Subject not found.") };

  const effectivePaperType =
    cls.level <= 5
      ? "MIXED"
      : input.paperType === "MCQ"
        ? "MCQ"
        : input.paperType === "MIXED"
          ? "MIXED"
          : "CQ";

  const capacity = await paperCapacity(tenant.institution.id, 1, {
    classId: cls.id,
    subjectId: subject.id,
  });
  if (!capacity.ok) return { error: t.text(capacity.error) };

  const setName = String(input.setName ?? "").trim().slice(0, 40);
  const customTitle = String(input.title ?? "").trim().slice(0, 120);
  const baseTitle = `${cls.name} ${subject.name} — ${effectivePaperType}`;
  const title = customTitle || (setName ? `${baseTitle} · ${setName}` : baseTitle);

  const paper = await db.paper.create({
    data: {
      institutionId: tenant.institution.id,
      examId: null,
      slotId: null,
      classId: cls.id,
      subjectId: subject.id,
      paperType: effectivePaperType,
      setName: setName || null,
      setNameBn: null,
      title,
      status: "DRAFT",
      totalMarks: 0,
      createdById: tenant.user.id,
    },
    select: { id: true },
  });

  if (capacity.usesCredit) {
    await consumePaperCredit(tenant.institution.id);
  }

  await recordAudit({
    action: "paper.created",
    entityType: "Paper",
    entityId: paper.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      standalone: true,
      classId: cls.id,
      subjectId: subject.id,
      paperType: effectivePaperType,
      setName: setName || null,
    },
  });

  revalidatePath("/papers");
  return { ok: true, paperId: paper.id };
}

export async function autosavePaper(
  paperId: string,
  payload: PaperAutosavePayload,
): Promise<PaperAutosaveResult> {
  const t = await getT();
  const access = await openPaper(paperId, PERMISSIONS.paperUpdate, false);
  if (!access.ok) return { ok: false, error: access.error };
  const { tenant, viewer, paper } = access.session;

  const requested: {
    questionId: string;
    marks: number;
    edit: PaperItemEdit | null;
  }[] = [];
  const seen = new Set<string>();
  const incomingItems = Array.isArray(payload?.items) ? payload.items : [];
  for (const entry of incomingItems.slice(0, MAX_PAPER_ITEMS)) {
    const questionId = typeof entry?.questionId === "string" ? entry.questionId : "";
    if (!questionId || seen.has(questionId)) continue;
    seen.add(questionId);
    requested.push({
      questionId,
      marks: clampItemMarks(entry.marks),
      edit: parseEditDraft(entry?.edit),
    });
  }

  const existingItems = await db.paperItem.findMany({
    where: { paperId: paper.id },
    select: {
      questionId: true,
      snapshot: true,
      question: { select: { questionTypeKey: true, sourceType: true } },
    },
  });
  const existingSnapshots = new Map<string, PaperQuestionSnapshot>();
  for (const item of existingItems) {
    const snapshot = parsePaperSnapshot(item.snapshot);
    if (snapshot) {
      existingSnapshots.set(
        item.questionId,
        withQuestionTypeKeys(snapshot, item.question),
      );
    }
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
        sourceType: true,
        questionTypeKey: true,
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
        error: t("Some selected questions are no longer available to you."),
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
    const base = snapshots.get(item.questionId);
    if (!base) continue;
    if (!item.edit) {
      items.push({ questionId: item.questionId, marks: item.marks, snapshot: base });
      continue;
    }
    const validated = validateQuestionDraft(item.edit.draft);
    if (!validated.ok) {
      return { ok: false, error: t.text(validated.error) };
    }
    items.push({
      questionId: item.questionId,
      marks: item.marks,
      snapshot: {
        ...base,
        language: item.edit.language,
        payload: validated.payload,
        marks: validated.marks,
        editedInPaper: true,
        capturedAt: new Date().toISOString(),
      },
    });
  }

  // Group order comes from the client's sections; a key it does not know is
  // appended where its first question appears. Keys themselves are re-derived
  // from the snapshots, so a stale client cannot invent a group.
  const sectionMeta = new Map<
    string,
    {
      title: string;
      choose: number | null;
      instruction: string;
      hideTitle: boolean;
      hideMarks: boolean;
      resetNumbering: boolean;
      display: "list" | "grouped" | "inline";
      partBackground?: boolean;
      partBold?: boolean;
      partAlign?: "left" | "center" | "right";
      anchorQuestionId?: string;
    }
  >();
  const sectionOrder: string[] = [];
  const itemIds = new Set(items.map((item) => item.questionId));
  const incomingSections = Array.isArray(payload?.sections) ? payload.sections : [];
  for (const section of incomingSections.slice(0, MAX_PAPER_ITEMS)) {
    const key = typeof section?.key === "string" ? section.key.trim() : "";
    if (!key || sectionMeta.has(key)) continue;
    const part = isPartGroup(key);
    if (part && !/^part:[A-Za-z0-9_-]{1,64}$/.test(key)) continue;
    const choose =
      typeof section.choose === "number" &&
      Number.isFinite(section.choose) &&
      section.choose >= 1
        ? Math.min(Math.floor(section.choose), MAX_PAPER_ITEMS)
        : null;
    const instruction =
      typeof section.instruction === "string"
        ? section.instruction.trim().slice(0, 400)
        : "";
    sectionMeta.set(key, {
      title: typeof section.title === "string" ? section.title : "",
      choose,
      instruction,
      hideTitle: section.hideTitle === true,
      hideMarks: section.hideMarks === true,
      resetNumbering: section.resetNumbering === true,
      display:
        section.display === "grouped" || section.display === "inline"
          ? section.display
          : "list",
      partBackground:
        part && section.partBackground === false ? false : undefined,
      partBold: part && section.partBold === false ? false : undefined,
      partAlign:
        part &&
        (section.partAlign === "left" ||
          section.partAlign === "center" ||
          section.partAlign === "right")
          ? section.partAlign
          : undefined,
      anchorQuestionId:
        part &&
        typeof section.anchorQuestionId === "string" &&
        itemIds.has(section.anchorQuestionId)
          ? section.anchorQuestionId
          : undefined,
    });
    sectionOrder.push(key);
  }

  const activeMcqKey = activeMcqGroupKey(items);
  const buckets = new Map<string, PaperBuilderItem[]>();
  for (const item of items) {
    const key = resolvedPaperGroupKey(item.snapshot, activeMcqKey);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }
  const orderedKeys = [
    ...sectionOrder.filter((key) => isPartGroup(key) || buckets.has(key)),
    ...[...buckets.keys()].filter((key) => !sectionOrder.includes(key)),
  ];
  const orderedItems = orderedKeys.flatMap((key) => buckets.get(key) ?? []);
  const sectionTypes = await sectionTypesForClassSubject(
    paper.classId,
    paper.subjectId,
  );
  const savedSections: PaperSectionTitle[] = orderedKeys.map((key) => {
    const meta = sectionMeta.get(key);
    return {
      key,
      title: meta?.title ?? "",
      ...(meta?.choose != null ? { choose: meta.choose } : {}),
      ...(meta?.instruction ? { instruction: meta.instruction } : {}),
      ...(meta?.hideTitle ? { hideTitle: true } : {}),
      ...(meta?.hideMarks ? { hideMarks: true } : {}),
      ...(meta?.resetNumbering ? { resetNumbering: true } : {}),
      ...(meta?.display === "grouped" || meta?.display === "inline" ? { display: meta.display } : {}),
      ...(meta?.partBackground === false ? { partBackground: false } : {}),
      ...(meta?.partBold === false ? { partBold: false } : {}),
      ...(meta?.partAlign ? { partAlign: meta.partAlign } : {}),
      ...(meta?.anchorQuestionId
        ? { anchorQuestionId: meta.anchorQuestionId }
        : {}),
    };
  });

  // “Answer any N” groups contribute only their required answers.
  const totalMarks = effectivePaperMarks(
    groupPaperItems(orderedItems, savedSections, sectionTypes),
  );
  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim().slice(0, 160)
      : paper.title;
  const setName =
    typeof payload.setName === "string"
      ? payload.setName.trim().slice(0, 40) || null
      : paper.setName;
  const setNameBn =
    typeof payload.setNameBn === "string"
      ? payload.setNameBn.trim().slice(0, 40) || null
      : paper.setNameBn;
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
    orderedItems.length === 0
      ? "DRAFT"
      : paper.status === "COMPLETE"
        ? "COMPLETE"
        : paper.status === "FINALIZED"
          ? "FINALIZED"
          : "IN_PROGRESS";

  await db.$transaction(async (tx) => {
    await tx.paperItem.deleteMany({ where: { paperId: paper.id } });
    await tx.paperSection.deleteMany({ where: { paperId: paper.id } });

    const sectionIdByKey = new Map<string, string>();
    let order = 0;
    for (const key of orderedKeys) {
      if (isGroupBlock(key)) continue;
      const part = isPartGroup(key);
      const first = buckets.get(key)?.[0];
      if (!first && !part) continue;
      const { label, labelBn } = part
        ? { label: "Part", labelBn: "অংশ" }
        : resolveTypeLabel(first!.snapshot, sectionTypes);
      const meta = sectionMeta.get(key);
      const section = await tx.paperSection.create({
        data: {
          paperId: paper.id,
          title: (meta?.title ?? "").trim().slice(0, 120),
          order,
          payload: {
            typeKey: key,
            label,
            labelBn,
            ...(meta?.choose != null ? { choose: meta.choose } : {}),
            ...(meta?.instruction ? { instruction: meta.instruction } : {}),
            ...(meta?.hideTitle ? { hideTitle: true } : {}),
            ...(meta?.hideMarks ? { hideMarks: true } : {}),
            ...(meta?.resetNumbering ? { resetNumbering: true } : {}),
            ...(meta?.display === "grouped" || meta?.display === "inline" ? { display: meta.display } : {}),
            ...(meta?.partBackground === false ? { partBackground: false } : {}),
            ...(meta?.partBold === false ? { partBold: false } : {}),
            ...(meta?.partAlign ? { partAlign: meta.partAlign } : {}),
            ...(meta?.anchorQuestionId
              ? { anchorQuestionId: meta.anchorQuestionId }
              : {}),
          } as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      sectionIdByKey.set(key, section.id);
      order += 1;
    }

    if (orderedItems.length > 0) {
      await tx.paperItem.createMany({
        data: orderedItems.map((item, index) => ({
          paperId: paper.id,
          questionId: item.questionId,
          position: index,
          sectionId:
            sectionIdByKey.get(resolvedPaperGroupKey(item.snapshot, activeMcqKey)) ??
            null,
          marks: item.marks,
          snapshot: item.snapshot as unknown as Prisma.InputJsonValue,
        })),
      });
    }
    await tx.paper.update({
      where: { id: paper.id },
      data: {
        title,
        setName,
        setNameBn,
        instructions,
        durationMin,
        totalMarks,
        status: nextStatus,
        updatedById: tenant.user.id,
      },
    });
  });

  return {
    ok: true,
    savedAt: new Date().toISOString(),
    count: orderedItems.length,
    totalMarks,
    duplicateQuestionIds: findDuplicateQuestionIds(orderedItems),
  };
}

type FinalizeResult =
  | { ok: true; version: number; duplicates: number }
  | { ok: false; error: string };

export async function finalizePaper(input: {
  paperId: string;
  reason?: string;
}): Promise<FinalizeResult> {
  const t = await getT();
  const access = await openPaper(input.paperId, PERMISSIONS.paperFinalize, false);
  if (!access.ok) return { ok: false, error: access.error };
  const { tenant, viewer, paper } = access.session;

  if (!canAccessPaper(viewer, resolvePaperScope(viewer, tenant.membership?.permissions, PERMISSIONS.paperUpdate), paper)) {
    return { ok: false, error: t("You cannot finalise this paper.") };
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
            sourceType: true,
            questionTypeKey: true,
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
        class: { select: { name: true, nameBn: true } },
        subject: { select: { name: true, nameBn: true } },
        exam: { select: { name: true, nameBn: true } },
        sections: {
          orderBy: { order: "asc" },
          select: { title: true, payload: true },
        },
      },
    }),
  ]);

  if (items.length === 0) {
    return { ok: false, error: t("Add at least one question before finalising.") };
  }

  const builderItems: PaperBuilderItem[] = [];
  for (const item of items) {
    const parsed = parsePaperSnapshot(item.snapshot);
    const snapshot =
      (parsed ? withQuestionTypeKeys(parsed, item.question) : null) ??
      buildQuestionSnapshot(item.question);
    if (!snapshot) continue;
    builderItems.push({
      questionId: item.questionId,
      marks: clampItemMarks(item.marks),
      snapshot,
    });
  }

  if (builderItems.length === 0) {
    return { ok: false, error: t("The paper's questions could not be read.") };
  }

  const savedSections = parsePaperSectionRows(meta.sections);
  const sectionTypes = await sectionTypesForClassSubject(
    paper.classId,
    paper.subjectId,
  );
  const groups = groupPaperItems(builderItems, savedSections, sectionTypes);

  const totalMarks = effectivePaperMarks(groups);
  const snapshot: PaperVersionSnapshot = {
    paper: {
      title: paper.title,
      setName: paper.setName,
      setNameBn: paper.setNameBn,
      paperType: paper.paperType,
      className: meta.class.name,
      classNameBn: meta.class.nameBn,
      subjectName: meta.subject.name,
      subjectNameBn: meta.subject.nameBn,
      examName: meta.exam?.name ?? null,
      examNameBn: meta.exam?.nameBn ?? null,
      totalMarks,
      durationMin: paper.durationMin,
      instructions: paper.instructions,
    },
    items: builderItems,
    sections: sectionRowsFromGroups(groups),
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
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: t("Your session expired. Sign in again.") };
  if (!can(tenant, PERMISSIONS.questionCreate)) {
    return { ok: false, error: t("You do not have permission to copy questions.") };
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
      questionTypeKey: true,
      language: true,
      marks: true,
      payload: true,
      fingerprint: true,
      source: true,
    },
  });
  if (!source) {
    return { ok: false, error: t("That global question is unavailable.") };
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
      return { ok: false, error: t("That saved copy could not be read.") };
    }
    return { ok: true, questionId: existing.id, existed: true, snapshot };
  }

  const payload = parseQuestionPayload(source.payload);
  if (!payload) {
    return { ok: false, error: t("That question's content could not be read.") };
  }

  const capacity = await questionCapacity(tenant.institution.id);
  if (!capacity.ok) return { ok: false, error: t.text(capacity.error) };

  const copy = await db.question.create({
    data: {
      institutionId: tenant.institution.id,
      classId: source.classId,
      subjectId: source.subjectId,
      classSubjectId: source.classSubjectId,
      chapterId: source.chapterId,
      lessonId: source.lessonId,
      type: source.type,
      questionTypeKey: source.questionTypeKey,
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
    return { ok: false, error: t("The copy was saved but could not be read.") };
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
  questionTypeKey?: string | null;
  /** Boxed reference text of a gap-fill question. */
  passage?: string;
  /** Gap-fill answers in (a)–(j) order. */
  gapAnswers?: string[];
  /** The ruled table of a table-completion question. */
  tableCompletion?: TableCompletion;
  /** The A/B/C grid of a matching or parts-of-sentences question. */
  matchingColumns?: MatchingColumns;
  /** The out-of-order sentences of a story-ordering question. */
  sentenceOrder?: SentenceOrder;
};

type SaveQuestionResult =
  | {
      ok: true;
      payload: ReturnType<typeof parseQuestionPayload>;
      marks: number | null;
      language: "BN" | "EN" | "MIXED";
      version: number;
      fingerprint: string;
      questionTypeKey: string | null;
    }
  | { ok: false; error: string };

export async function saveInstitutionQuestion(
  input: InstitutionQuestionInput,
): Promise<SaveQuestionResult> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: t("Your session expired. Sign in again.") };

  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const scope = tenant.user.isPlatformAdmin
    ? "ALL"
    : permissionScope(tenant.membership?.permissions, PERMISSIONS.questionUpdate);
  if (!scope) {
    return { ok: false, error: t("You do not have permission to edit questions.") };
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
      classId: true,
      subjectId: true,
      questionTypeKey: true,
    },
  });
  if (!question) {
    return { ok: false, error: t("Only your institution's own questions can be edited.") };
  }
  if (question.type === "GROUP") {
    return {
      ok: false,
      error: t("That question can only be edited inside its paper."),
    };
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

  const updated = await db.question.update({
    where: { id: question.id },
    data: {
      language: input.language,
      questionTypeKey: nextQuestionTypeKey,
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
      questionTypeKey: true,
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
    questionTypeKey: updated.questionTypeKey,
  };
}

type VersionResult =
  | { ok: true; snapshot: PaperVersionSnapshot }
  | { ok: false; error: string };

export async function loadPaperVersion(versionId: string): Promise<VersionResult> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) return { ok: false, error: t("Your session expired. Sign in again.") };

  const viewer = tenantViewer(tenant);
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
          classId: true,
          subjectId: true,
        },
      },
    },
  });

  if (!version || !canAccessPaper(viewer, scope, version.paper)) {
    return { ok: false, error: t("That version is unavailable.") };
  }

  const snapshot = parseVersionSnapshot(version.snapshot);
  if (!snapshot) return { ok: false, error: t("That version could not be read.") };
  return { ok: true, snapshot };
}

type CopyContentResult =
  | {
      ok: true;
      items: PaperBuilderItem[];
      sections: PaperSectionTitle[];
      totalMarks: number;
    }
  | { ok: false; error: string };

/**
 * Replaces the target set's questions with the ones a finalised set was built
 * from. The target stays editable; the source is never modified.
 */
export async function copyPaperContent(input: {
  targetPaperId: string;
  sourcePaperId: string;
}): Promise<CopyContentResult> {
  const t = await getT();
  const access = await openPaper(
    input.targetPaperId,
    PERMISSIONS.paperUpdate,
    false,
  );
  if (!access.ok) return { ok: false, error: access.error };
  const { tenant, viewer, paper: target } = access.session;

  if (input.sourcePaperId === target.id) {
    return { ok: false, error: t("Choose a different set to copy from.") };
  }

  const source = await db.paper.findFirst({
    where: {
      id: input.sourcePaperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
      status: "FINALIZED",
    },
    select: {
      id: true,
      institutionId: true,
      createdById: true,
      classId: true,
      subjectId: true,
      paperType: true,
      sections: {
        orderBy: { order: "asc" },
        select: { title: true, payload: true },
      },
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        select: { snapshot: true },
      },
    },
  });
  const viewScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperView,
  );
  if (!source || !canAccessPaper(viewer, viewScope, source)) {
    return { ok: false, error: t("That set is unavailable.") };
  }
  const [sourceClasses, targetClasses] = await Promise.all([
    curriculumClassIds(source.classId),
    curriculumClassIds(target.classId),
  ]);
  if (
    !sourceClasses.some((id) => targetClasses.includes(id)) ||
    source.subjectId !== target.subjectId ||
    source.paperType !== target.paperType
  ) {
    return {
      ok: false,
      error: t("That set is for a different class, subject or question type."),
    };
  }

  const version = source.versions[0]
    ? parseVersionSnapshot(source.versions[0].snapshot)
    : null;
  let items: PaperBuilderItem[] = (version?.items ?? []).slice(
    0,
    MAX_PAPER_ITEMS,
  );

  if (items.length === 0) {
    const rows = await db.paperItem.findMany({
      where: { paperId: source.id },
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
            sourceType: true,
            questionTypeKey: true,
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
    });
    items = toBuilderItems(rows).slice(0, MAX_PAPER_ITEMS);
  }

  if (items.length === 0) {
    return { ok: false, error: t("That set has no questions to copy.") };
  }

  let sections: PaperGroupSection[] | undefined = version?.sections;
  if (!sections) {
    const savedSections = parsePaperSectionRows(source.sections);
    const sectionTypes = await sectionTypesForClassSubject(
      source.classId,
      source.subjectId,
    );
    sections = sectionRowsFromGroups(
      groupPaperItems(items, savedSections, sectionTypes),
    );
  }

  const totalMarks = effectivePaperMarks(groupPaperItems(items, sections ?? []));

  await db.$transaction(async (tx) => {
    await tx.paperItem.deleteMany({ where: { paperId: target.id } });
    await tx.paperSection.deleteMany({ where: { paperId: target.id } });

    const sectionIdByKey = new Map<string, string>();
    let order = 0;
    for (const section of sections ?? []) {
      if (isGroupBlock(section.key)) continue;
      const created = await tx.paperSection.create({
        data: {
          paperId: target.id,
          title: section.title.trim().slice(0, 120),
          order,
          payload: {
            typeKey: section.key,
            label: section.label,
            labelBn: section.labelBn,
            ...(section.choose != null ? { choose: section.choose } : {}),
            ...(section.instruction ? { instruction: section.instruction } : {}),
            ...(section.hideTitle ? { hideTitle: true } : {}),
            ...(section.hideMarks ? { hideMarks: true } : {}),
            ...(section.resetNumbering ? { resetNumbering: true } : {}),
            ...(section.display === "grouped" || section.display === "inline" ? { display: section.display } : {}),
            ...(section.partBackground === false
              ? { partBackground: false }
              : {}),
            ...(section.partBold === false ? { partBold: false } : {}),
            ...(section.partAlign ? { partAlign: section.partAlign } : {}),
            ...(section.anchorQuestionId
              ? { anchorQuestionId: section.anchorQuestionId }
              : {}),
          } as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      sectionIdByKey.set(section.key, created.id);
      order += 1;
    }

    const copyMcqKey = activeMcqGroupKey(items);
    await tx.paperItem.createMany({
      data: items.map((item, index) => ({
        paperId: target.id,
        questionId: item.questionId,
        position: index,
        sectionId:
          sectionIdByKey.get(resolvedPaperGroupKey(item.snapshot, copyMcqKey)) ??
          null,
        marks: item.marks,
        snapshot: item.snapshot as unknown as Prisma.InputJsonValue,
      })),
    });
    await tx.paper.update({
      where: { id: target.id },
      data: {
        totalMarks,
        status: "IN_PROGRESS",
        updatedById: tenant.user.id,
      },
    });
  });

  await recordAudit({
    action: "paper.copied",
    entityType: "Paper",
    entityId: target.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { sourcePaperId: source.id, count: items.length, totalMarks },
  });

  revalidatePath("/papers");
  revalidatePath(`/papers/${target.id}/edit`);
  if (target.examId) revalidatePath(`/exams/${target.examId}`);

  return {
    ok: true,
    items,
    sections: (sections ?? []).map(
      ({ key, title, choose, instruction, hideTitle, hideMarks, resetNumbering, display }) => ({
        key,
        title,
        ...(choose != null ? { choose } : {}),
        ...(instruction ? { instruction } : {}),
        ...(hideTitle ? { hideTitle } : {}),
        ...(hideMarks ? { hideMarks } : {}),
        ...(resetNumbering ? { resetNumbering: true } : {}),
        ...(display === "grouped" || display === "inline" ? { display } : {}),
      }),
    ),
    totalMarks,
  };
}

type SaveFromPaperResult =
  | {
      ok: true;
      questionId: string;
      existed: boolean;
      snapshot: PaperQuestionSnapshot;
    }
  | { ok: false; error: string };

/** Copies a paper's (possibly edited) question into the institution library. */
export async function savePaperItemToLibrary(input: {
  paperId: string;
  questionId: string;
}): Promise<SaveFromPaperResult> {
  const t = await getT();
  const access = await openPaper(input.paperId, PERMISSIONS.paperView);
  if (!access.ok) return { ok: false, error: access.error };
  const { tenant, paper } = access.session;

  if (!can(tenant, PERMISSIONS.questionCreate)) {
    return { ok: false, error: t("You do not have permission to add questions.") };
  }

  const item = await db.paperItem.findFirst({
    where: { paperId: paper.id, questionId: input.questionId },
    select: { snapshot: true },
  });
  const snapshot = item ? parsePaperSnapshot(item.snapshot) : null;
  if (!snapshot) {
    return { ok: false, error: t("That question's content could not be read.") };
  }

  const fingerprint = buildFingerprint(snapshot.type, snapshot.payload);
  const questionFields = {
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
    unlisted: true,
  } as const;

  const existing = await db.question.findFirst({
    where: {
      institutionId: tenant.institution.id,
      fingerprint,
      deletedAt: null,
    },
    select: questionFields,
  });
  if (existing) {
    // A question scanned straight into a paper joins the library on request.
    if (existing.unlisted) {
      await db.question.update({
        where: { id: existing.id },
        data: { unlisted: false },
      });
    }
    const saved = buildQuestionSnapshot(existing);
    if (saved) {
      return {
        ok: true,
        questionId: existing.id,
        existed: true,
        snapshot: saved,
      };
    }
  }

  const capacity = await questionCapacity(tenant.institution.id);
  if (!capacity.ok) return { ok: false, error: t.text(capacity.error) };

  const typeOption = await defaultQuestionTypeForShape(
    snapshot.classId,
    snapshot.subjectId,
    snapshot.type === "MCQ" ? "mcq" : "parts",
  );

  const created = await db.question.create({
    data: {
      institutionId: tenant.institution.id,
      classId: snapshot.classId,
      subjectId: snapshot.subjectId,
      classSubjectId: snapshot.classSubjectId,
      chapterId: snapshot.chapterId,
      lessonId: snapshot.lessonId,
      type: snapshot.type,
      questionTypeKey: typeOption?.key ?? null,
      status: "DRAFT",
      language: snapshot.language,
      marks: snapshot.marks,
      payload: snapshot.payload as unknown as Prisma.InputJsonValue,
      searchText: buildSearchText(snapshot.type, snapshot.payload),
      fingerprint,
      source: "Saved from paper",
      createdById: tenant.user.id,
    },
    select: questionFields,
  });

  await recordAudit({
    action: "question.saved_from_paper",
    entityType: "Question",
    entityId: created.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { paperId: paper.id, sourceQuestionId: snapshot.questionId },
  });

  revalidatePath("/library");
  revalidatePath("/papers");

  const saved = buildQuestionSnapshot(created);
  if (!saved) {
    return { ok: false, error: t("The copy was saved but could not be read.") };
  }
  return { ok: true, questionId: created.id, existed: false, snapshot: saved };
}
