"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import {
  groupKindDef,
  isGroupShape,
  isPrimaryLevel,
  sectionMarks,
  SHAPE_STORAGE_TYPE,
  type GroupItem,
  type GroupShape,
} from "@/lib/group-kinds";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { canAccessPaper, resolvePaperScope } from "@/lib/paper-access";
import { buildQuestionSnapshot, toBuilderItems } from "@/lib/paper-queries";
import type { PaperBuilderItem } from "@/lib/paper-types";
import { clampItemMarks, MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { PERMISSIONS } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  buildSearchText,
  isGroupPayload,
  MAX_GROUP_ITEMS,
  normalizeForCompare,
  parseQuestionPayload,
} from "@/lib/questions";
import { consumePaperCredit, paperCapacity } from "@/lib/quota";
import { hasAutoGenerateAccess } from "@/lib/result-card-access";
import { sectionTypesForClassSubject } from "@/lib/section-types";
import { requireWriteAccess } from "@/lib/subscription-access";
import { curriculumClassIds, curriculumOwnerClassId } from "@/lib/taxonomy-alias";
import { can, requireTenant, tenantViewer } from "@/lib/tenant";

export type AutoPaperSubjectOption = {
  id: string;
  name: string;
  nameBn: string | null;
  code: string | null;
  questionCount: number;
};

export type AutoPaperTypeBucket = {
  key: string;
  label: string;
  labelBn: string;
  storageType: "MCQ" | "CQ";
  count: number;
  totalMarks: number;
};

export type AutoPaperChapterOption = {
  id: string;
  name: string;
  nameBn: string | null;
  questionCount: number;
  typeBuckets: AutoPaperTypeBucket[];
};

export type AutoPaperLinkedType = {
  key: string;
  label: string;
  labelBn: string;
  storageType: "MCQ" | "CQ";
};

export type AutoPaperChaptersResult = {
  chapters: AutoPaperChapterOption[];
  linkedTypes: AutoPaperLinkedType[];
};

const SET_LABELS = [
  { en: "Set A", bn: "ক সেট" },
  { en: "Set B", bn: "খ সেট" },
  { en: "Set C", bn: "গ সেট" },
  { en: "Set D", bn: "ঘ সেট" },
] as const;

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export type AutoGenerateCountScope = "total" | "per_chapter";

export type AutoPaperSourceScope = "all" | "board_only" | "non_board";

export type AutoPaperBoardFilter = {
  scope?: AutoPaperSourceScope;
  boardName?: string | null;
  boardYear?: number | null;
};

function buildBoardQuestionWhere(
  filter?: AutoPaperBoardFilter,
): Prisma.QuestionWhereInput {
  if (!filter?.scope || filter.scope === "all") return {};
  if (filter.scope === "non_board") return { isBoardQuestion: false };
  return {
    isBoardQuestion: true,
    ...(filter.boardName?.trim() ? { boardName: filter.boardName.trim() } : {}),
    ...(filter.boardYear && Number.isFinite(filter.boardYear)
      ? { boardYear: filter.boardYear }
      : {}),
  };
}

function pickQuestionsFromPool<
  T extends {
    type: string;
    chapterId: string | null;
    questionTypeKey: string | null;
    sourceType: string | null;
  },
>(
  pool: T[],
  mode: "all" | "mcq" | "mixed" | "custom",
  count: number,
  customCounts: Record<string, number> | undefined,
): T[] {
  const getKey = (q: T) =>
    q.questionTypeKey?.trim() || q.sourceType?.trim() || q.type;

  if (mode === "mcq") {
    return shuffle(pool.filter((q) => q.type === "MCQ")).slice(0, count);
  }
  if (mode === "custom") {
    const counts = customCounts ?? {};
    const byKey = new Map<string, T[]>();
    for (const q of pool) {
      const k = getKey(q);
      const list = byKey.get(k);
      if (list) list.push(q);
      else byKey.set(k, [q]);
    }
    const picked: T[] = [];
    for (const [k, rawWanted] of Object.entries(counts)) {
      const wanted = Math.max(0, Math.round(rawWanted || 0));
      if (wanted === 0) continue;
      picked.push(...shuffle(byKey.get(k) ?? []).slice(0, wanted));
    }
    return picked;
  }
  if (mode === "mixed") {
    const byKey = new Map<string, T[]>();
    for (const q of pool) {
      const k = getKey(q);
      const list = byKey.get(k);
      if (list) list.push(q);
      else byKey.set(k, [q]);
    }
    const keys = Array.from(byKey.keys());
    const shuffledPools = new Map(
      keys.map((k) => [k, shuffle(byKey.get(k) ?? [])]),
    );
    const picked: T[] = [];
    let remaining = count;
    let round = 0;
    while (remaining > 0) {
      let addedInRound = false;
      for (const k of keys) {
        if (remaining <= 0) break;
        const bucket = shuffledPools.get(k)!;
        if (round < bucket.length) {
          picked.push(bucket[round]);
          remaining -= 1;
          addedInRound = true;
        }
      }
      if (!addedInRound) break;
      round += 1;
    }
    return picked;
  }
  return shuffle(pool).slice(0, count);
}

function pickQuestionsWithScope<
  T extends {
    type: string;
    chapterId: string | null;
    questionTypeKey: string | null;
    sourceType: string | null;
  },
>(
  candidates: T[],
  mode: "all" | "mcq" | "mixed" | "custom",
  count: number,
  countScope: AutoGenerateCountScope,
  selectedChapters: string[],
  customCounts: Record<string, number> | undefined,
): T[] {
  if (countScope !== "per_chapter") {
    return pickQuestionsFromPool(candidates, mode, count, customCounts);
  }

  const byChapter = new Map<string, T[]>();
  for (const q of candidates) {
    const chKey = q.chapterId ?? "__none__";
    const list = byChapter.get(chKey);
    if (list) list.push(q);
    else byChapter.set(chKey, [q]);
  }

  const chapterOrder =
    selectedChapters.length > 0
      ? selectedChapters.filter((id) => byChapter.has(id))
      : Array.from(byChapter.keys());

  const picked: T[] = [];
  for (const chId of chapterOrder) {
    const chPool = byChapter.get(chId);
    if (!chPool || chPool.length === 0) continue;
    picked.push(...pickQuestionsFromPool(chPool, mode, count, customCounts));
  }
  return picked;
}

function resolveTypeBucketMeta(
  q: {
    type: string;
    questionTypeKey: string | null;
    sourceType: string | null;
  },
  linkedMap: Map<string, AutoPaperLinkedType>,
): { key: string; label: string; labelBn: string; storageType: "MCQ" | "CQ" } {
  const key = q.questionTypeKey?.trim() || q.sourceType?.trim() || q.type;
  const linked = q.questionTypeKey ? linkedMap.get(q.questionTypeKey) : undefined;
  const storageType: "MCQ" | "CQ" = q.type === "MCQ" ? "MCQ" : "CQ";
  if (linked) {
    return linked;
  }
  const def = q.questionTypeKey ? groupKindDef(q.questionTypeKey) : undefined;
  if (def) {
    return {
      key,
      label: def.label,
      labelBn: def.labelBn || def.label,
      storageType,
    };
  }
  if (q.sourceType?.trim()) {
    return {
      key,
      label: q.sourceType.trim(),
      labelBn: q.sourceType.trim(),
      storageType,
    };
  }
  return {
    key,
    label: storageType === "MCQ" ? "Multiple Choice (MCQ)" : "Creative / Written (CQ)",
    labelBn: storageType === "MCQ" ? "বহুনির্বাচনী" : "সৃজনশীল / লিখিত",
    storageType,
  };
}

export async function getAutoPaperSubjects(
  classId: string,
  boardFilter?: AutoPaperBoardFilter,
): Promise<AutoPaperSubjectOption[]> {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.paperCreate)) return [];

  const ownerClassId = await curriculumOwnerClassId(classId);
  const classIds = await curriculumClassIds(classId);
  const boardWhere = buildBoardQuestionWhere(boardFilter);

  const [classSubjects, counts] = await Promise.all([
    db.classSubject.findMany({
      where: {
        classId: ownerClassId,
        isActive: true,
        subject: { isActive: true },
      },
      orderBy: [{ subject: { order: "asc" } }, { subject: { name: "asc" } }],
      select: {
        subjectCode: true,
        subject: {
          select: { id: true, name: true, nameBn: true },
        },
      },
    }),
    db.question.groupBy({
      by: ["subjectId"],
      where: {
        institutionId: null,
        status: "PUBLISHED",
        deletedAt: null,
        unlisted: false,
        classId: { in: classIds },
        type: { in: ["MCQ", "CQ"] },
        ...boardWhere,
      },
      _count: { _all: true },
    }),
  ]);

  const countMap = new Map(counts.map((c) => [c.subjectId, c._count._all]));
  return classSubjects.map((cs) => ({
    id: cs.subject.id,
    name: cs.subject.name,
    nameBn: cs.subject.nameBn,
    code: cs.subjectCode,
    questionCount: countMap.get(cs.subject.id) ?? 0,
  }));
}

export async function getAutoPaperChapters(
  classId: string,
  subjectId: string,
  boardFilter?: AutoPaperBoardFilter,
): Promise<AutoPaperChaptersResult> {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.paperCreate)) {
    return { chapters: [], linkedTypes: [] };
  }

  const ownerClassId = await curriculumOwnerClassId(classId);
  const classIds = await curriculumClassIds(classId);
  const boardWhere = buildBoardQuestionWhere(boardFilter);

  const classSubject = await db.classSubject.findFirst({
    where: { classId: ownerClassId, subjectId, isActive: true },
    select: { id: true },
  });
  if (!classSubject) return { chapters: [], linkedTypes: [] };

  const [chapters, questions, sectionTypes] = await Promise.all([
    db.chapter.findMany({
      where: { classSubjectId: classSubject.id },
      orderBy: [{ order: "asc" }, { title: "asc" }],
      select: { id: true, title: true, titleBn: true },
    }),
    db.question.findMany({
      where: {
        institutionId: null,
        status: "PUBLISHED",
        deletedAt: null,
        unlisted: false,
        classId: { in: classIds },
        subjectId,
        chapterId: { not: null },
        type: { in: ["MCQ", "CQ"] },
        ...boardWhere,
      },
      select: {
        chapterId: true,
        type: true,
        questionTypeKey: true,
        sourceType: true,
        marks: true,
      },
    }),
    sectionTypesForClassSubject(classId, subjectId),
  ]);

  const linkedTypes: AutoPaperLinkedType[] = sectionTypes.map((st) => ({
    key: st.key,
    label: st.label,
    labelBn: st.labelBn || st.label,
    storageType: SHAPE_STORAGE_TYPE[st.shape],
  }));
  const linkedMap = new Map(linkedTypes.map((lt) => [lt.key, lt]));

  const byChapter = new Map<string, Map<string, AutoPaperTypeBucket>>();

  for (const q of questions) {
    if (!q.chapterId) continue;
    let chapterBuckets = byChapter.get(q.chapterId);
    if (!chapterBuckets) {
      chapterBuckets = new Map();
      byChapter.set(q.chapterId, chapterBuckets);
    }
    const meta = resolveTypeBucketMeta(q, linkedMap);
    const existing = chapterBuckets.get(meta.key);
    const m = clampItemMarks(q.marks);
    if (existing) {
      existing.count += 1;
      existing.totalMarks += m;
    } else {
      chapterBuckets.set(meta.key, {
        key: meta.key,
        label: meta.label,
        labelBn: meta.labelBn,
        storageType: meta.storageType,
        count: 1,
        totalMarks: m,
      });
    }
  }

  return {
    chapters: chapters.map((ch) => {
      const buckets = Array.from(byChapter.get(ch.id)?.values() ?? []);
      const questionCount = buckets.reduce((sum, b) => sum + b.count, 0);
      return {
        id: ch.id,
        name: ch.title,
        nameBn: ch.titleBn,
        questionCount,
        typeBuckets: buckets,
      };
    }),
    linkedTypes,
  };
}

export async function createAutoGeneratedPapers(input: {
  classId: string;
  subjectId: string;
  chapterIds: string[];
  paperType: "CQ" | "MCQ" | "MIXED";
  mode: "all" | "mcq" | "mixed" | "custom";
  totalCount: number;
  countScope?: AutoGenerateCountScope;
  customCounts?: Record<string, number>;
  boardFilter?: AutoPaperBoardFilter;
  setsCount: number;
  title?: string;
}): Promise<
  | { ok: true; paperIds: string[] }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.paperCreate)) {
    return { ok: false, error: t("You do not have permission to create papers.") };
  }
  if (!(await hasAutoGenerateAccess(tenant.institution.id))) {
    return {
      ok: false,
      error: "Your current plan does not include Auto Generate Paper.",
    };
  }

  const setsCount = Math.min(Math.max(Math.round(input.setsCount || 1), 1), 4);
  const totalCount = Math.min(Math.max(Math.round(input.totalCount || 1), 1), 100);
  const chapterIds = Array.from(new Set(input.chapterIds)).filter(Boolean);

  if (!input.classId || !input.subjectId || chapterIds.length === 0) {
    return { ok: false, error: t("Please select class, subject, and at least one chapter.") };
  }

  const cls = await db.class.findFirst({
    where: { id: input.classId, isActive: true },
    select: { id: true, name: true, nameBn: true, level: true },
  });
  if (!cls) return { ok: false, error: t("Class not found.") };

  const ownerClassId = await curriculumOwnerClassId(cls.id);
  const classIds = await curriculumClassIds(cls.id);

  const classSubject = await db.classSubject.findFirst({
    where: {
      classId: ownerClassId,
      subjectId: input.subjectId,
      isActive: true,
      subject: { isActive: true },
    },
    select: { subject: { select: { id: true, name: true, nameBn: true } } },
  });
  const subject = classSubject?.subject;
  if (!subject) return { ok: false, error: t("Subject not found.") };

  const capacity = await paperCapacity(tenant.institution.id, setsCount, {
    classId: cls.id,
    subjectId: subject.id,
  });
  if (!capacity.ok) {
    return { ok: false, error: t.text(capacity.error) };
  }

  const effectiveRequestedPaperType: "CQ" | "MCQ" | "MIXED" =
    input.paperType === "MCQ"
      ? "MCQ"
      : input.paperType === "MIXED" && cls.level <= 5
        ? "MIXED"
        : "CQ";

  const typeFilter: Prisma.EnumQuestionTypeFilter<"Question"> | "MCQ" =
    effectiveRequestedPaperType === "MCQ" ? "MCQ" : { in: ["MCQ", "CQ"] };

  const candidates = await db.question.findMany({
    where: {
      institutionId: null,
      status: "PUBLISHED",
      deletedAt: null,
      unlisted: false,
      classId: { in: classIds },
      subjectId: subject.id,
      chapterId: { in: chapterIds },
      type: typeFilter,
      ...buildBoardQuestionWhere(input.boardFilter),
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
      questionTypeKey: true,
      sourceType: true,
    },
  });

  if (candidates.length === 0) {
    return { ok: false, error: t("No questions found in the selected chapters.") };
  }

  const getKey = (q: (typeof candidates)[number]) =>
    q.questionTypeKey?.trim() || q.sourceType?.trim() || q.type;

  const createdIds: string[] = [];

  for (let s = 0; s < setsCount; s++) {
    const picked = pickQuestionsWithScope(
      candidates,
      input.mode,
      totalCount,
      input.countScope ?? "total",
      chapterIds,
      input.customCounts,
    );

    if (picked.length === 0) {
      return {
        ok: false,
        error: t("Not enough matching questions for the selected options."),
      };
    }

    // Group picked questions by type key so sections stay contiguous (MCQ first, then others)
    const keyOrder: string[] = [];
    const grouped = new Map<string, typeof candidates>();
    for (const q of picked) {
      const k = getKey(q);
      if (!grouped.has(k)) {
        grouped.set(k, []);
        keyOrder.push(k);
      }
      grouped.get(k)!.push(q);
    }
    keyOrder.sort((a, b) => {
      const aMcq = grouped.get(a)?.[0]?.type === "MCQ" ? 0 : 1;
      const bMcq = grouped.get(b)?.[0]?.type === "MCQ" ? 0 : 1;
      return aMcq - bMcq;
    });
    const ordered = keyOrder.flatMap((k) => grouped.get(k)!);

    const effectivePaperType = effectiveRequestedPaperType;

    const setInfo = setsCount > 1 ? SET_LABELS[s] : null;
    const customTitle = String(input.title ?? "").trim().slice(0, 120);
    const baseTitle = customTitle || `${cls.name} ${subject.name} — ${effectivePaperType}`;
    const title = setInfo ? `${baseTitle} · ${setInfo.en}` : baseTitle;

    const itemRows = ordered
      .map((q, idx) => {
        const snapshot = buildQuestionSnapshot(q);
        if (!snapshot) return null;
        return {
          questionId: q.id,
          position: idx + 1,
          marks: clampItemMarks(q.marks),
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
        };
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row));

    const totalMarks = itemRows.reduce((sum, r) => sum + r.marks, 0);

    const paper = await db.paper.create({
      data: {
        institutionId: tenant.institution.id,
        examId: null,
        slotId: null,
        classId: cls.id,
        subjectId: subject.id,
        paperType: effectivePaperType,
        setName: setInfo?.en ?? null,
        setNameBn: setInfo?.bn ?? null,
        title,
        status: "DRAFT",
        totalMarks,
        createdById: tenant.user.id,
        items: {
          createMany: {
            data: itemRows,
          },
        },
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
        autoGenerated: true,
        classId: cls.id,
        subjectId: subject.id,
        paperType: effectivePaperType,
        setName: setInfo?.en ?? null,
        itemCount: itemRows.length,
      },
    });

    createdIds.push(paper.id);
  }

  revalidatePath("/papers");
  return { ok: true, paperIds: createdIds };
}

/* ------------------------------------------------------------------ */
/* In-Builder Auto Generate (supports both 6–12 and Play–5 papers)     */
/* ------------------------------------------------------------------ */

export type AutoGenerateSource = "all" | "global" | "library";
export type AutoGenerateStrategy = "append" | "replace";

export type BuilderPrimarySectionBucket = {
  key: string;
  label: string;
  labelBn: string;
  perItemMarks: number;
  defaultChoose: number;
  totalItems: number;
  byChapter: Record<string, number>;
  unassignedItems: number;
};

export type BuilderAutoGeneratePoolResult =
  | {
      ok: true;
      isPrimary: true;
      paperType: "MIXED";
      chapters: { id: string; name: string; nameBn: string | null; itemCount: number }[];
      unassignedCount: number;
      primarySections: BuilderPrimarySectionBucket[];
    }
  | {
      ok: true;
      isPrimary: false;
      paperType: "CQ" | "MCQ" | "MIXED";
      chapters: AutoPaperChapterOption[];
      linkedTypes: AutoPaperLinkedType[];
    }
  | { ok: false; error: string };

function sourceWhereFilter(
  source: AutoGenerateSource,
  institutionId: string,
): Prisma.QuestionWhereInput {
  if (source === "global") {
    return { institutionId: null, status: "PUBLISHED" };
  }
  if (source === "library") {
    return { institutionId, status: { in: ["DRAFT", "PUBLISHED"] } };
  }
  return {
    OR: [
      { institutionId: null, status: "PUBLISHED" },
      { institutionId, status: { in: ["DRAFT", "PUBLISHED"] } },
    ],
  };
}

async function openEditablePaperForAutoGen(paperId: string) {
  const t = await getT();
  const tenant = await requireTenant();
  const viewer = tenantViewer(tenant);
  const updateScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperUpdate,
  );
  if (!updateScope) {
    return {
      ok: false as const,
      error: t("You do not have permission to edit this paper."),
    };
  }
  const paper = await db.paper.findFirst({
    where: {
      id: paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      title: true,
      status: true,
      paperType: true,
      classId: true,
      subjectId: true,
      institutionId: true,
      createdById: true,
      class: { select: { id: true, name: true, nameBn: true, level: true } },
      subject: { select: { id: true, name: true, nameBn: true } },
    },
  });
  if (!paper || !canAccessPaper(viewer, updateScope, paper)) {
    return { ok: false as const, error: t("That paper is unavailable.") };
  }
  if (paper.status === "FINALIZED") {
    return {
      ok: false as const,
      error: t("This paper is finalised and cannot be edited."),
    };
  }
  return { ok: true as const, tenant, paper };
}

export async function getBuilderAutoGeneratePool(input: {
  paperId: string;
  source: AutoGenerateSource;
}): Promise<BuilderAutoGeneratePoolResult> {
  const opened = await openEditablePaperForAutoGen(input.paperId);
  if (!opened.ok) return { ok: false, error: opened.error };
  const { tenant, paper } = opened;
  if (!(await hasAutoGenerateAccess(tenant.institution.id))) {
    return {
      ok: false,
      error: "Your current plan does not include Auto Generate Paper.",
    };
  }

  const ownerClassId = await curriculumOwnerClassId(paper.classId);
  const classIds = await curriculumClassIds(paper.classId);
  const isPrimaryPaper =
    paper.paperType === "MIXED" && isPrimaryLevel(paper.class.level);

  const [classSubject, rawLinkedTypes] = await Promise.all([
    db.classSubject.findFirst({
      where: { classId: ownerClassId, subjectId: paper.subjectId, isActive: true },
      select: {
        id: true,
        chapters: {
          orderBy: { order: "asc" },
          select: { id: true, title: true, titleBn: true },
        },
      },
    }),
    sectionTypesForClassSubject(paper.classId, paper.subjectId),
  ]);

  const chaptersList = classSubject?.chapters ?? [];
  const srcFilter = sourceWhereFilter(input.source, tenant.institution.id);

  if (isPrimaryPaper) {
    const groupRows = await db.question.findMany({
      where: {
        deletedAt: null,
        unlisted: false,
        type: "GROUP",
        classId: { in: classIds },
        subjectId: paper.subjectId,
        groupKind: { not: null },
        ...srcFilter,
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true, groupKind: true, payload: true },
    });

    const sectionByKind = new Map(
      rawLinkedTypes
        .filter((st) => isGroupShape(st.shape))
        .map((st) => [
          st.key,
          {
            key: st.key,
            label: st.label,
            labelBn: st.labelBn || st.label,
            perItemMarks: st.perItemMarks,
            defaultChoose: st.defaultChoose || 1,
            totalItems: 0,
            byChapter: {} as Record<string, number>,
            unassignedItems: 0,
          },
        ]),
    );

    const knownChapterIds = new Set(chaptersList.map((ch) => ch.id));
    const seen = new Set<string>();
    const chapterCounts = new Map<string, number>();
    let unassignedCount = 0;

    for (const row of groupRows) {
      if (!row.groupKind) continue;
      const payload = parseQuestionPayload(row.payload);
      if (!payload || !isGroupPayload(payload)) continue;

      let bucket = sectionByKind.get(row.groupKind);
      if (!bucket) {
        const def = groupKindDef(row.groupKind);
        bucket = {
          key: row.groupKind,
          label: payload.label || def?.label || row.groupKind,
          labelBn: payload.labelBn || def?.labelBn || row.groupKind,
          perItemMarks: payload.perItemMarks || def?.perItemMarks || 1,
          defaultChoose: def?.defaultChoose || 1,
          totalItems: 0,
          byChapter: {},
          unassignedItems: 0,
        };
        sectionByKind.set(row.groupKind, bucket);
      }

      payload.items.forEach((item, idx) => {
        const norm = normalizeForCompare(item.prompt);
        const key = `${row.groupKind}:${norm || `${row.id}:${idx}`}`;
        if (seen.has(key)) return;
        seen.add(key);

        bucket.totalItems += 1;
        if (item.chapterId && knownChapterIds.has(item.chapterId)) {
          bucket.byChapter[item.chapterId] =
            (bucket.byChapter[item.chapterId] ?? 0) + 1;
          chapterCounts.set(
            item.chapterId,
            (chapterCounts.get(item.chapterId) ?? 0) + 1,
          );
        } else {
          bucket.unassignedItems += 1;
          unassignedCount += 1;
        }
      });
    }

    return {
      ok: true,
      isPrimary: true,
      paperType: "MIXED",
      chapters: chaptersList.map((ch) => ({
        id: ch.id,
        name: ch.title,
        nameBn: ch.titleBn,
        itemCount: chapterCounts.get(ch.id) ?? 0,
      })),
      unassignedCount,
      primarySections: Array.from(sectionByKind.values()).filter(
        (b) => b.totalItems > 0,
      ),
    };
  }

  // 6–12 (or CQ/MCQ paper)
  const linkedTypes: AutoPaperLinkedType[] = rawLinkedTypes.map((st) => ({
    key: st.key,
    label: st.label,
    labelBn: st.labelBn || st.label,
    storageType: SHAPE_STORAGE_TYPE[st.shape],
  }));
  const linkedMap = new Map(linkedTypes.map((lt) => [lt.key, lt]));

  const typeFilter: Prisma.EnumQuestionTypeFilter<"Question"> | "MCQ" =
    paper.paperType === "MCQ" ? "MCQ" : { in: ["MCQ", "CQ"] };

  const questions = await db.question.findMany({
    where: {
      deletedAt: null,
      unlisted: false,
      classId: { in: classIds },
      subjectId: paper.subjectId,
      type: typeFilter,
      ...srcFilter,
    },
    select: {
      chapterId: true,
      type: true,
      questionTypeKey: true,
      sourceType: true,
      marks: true,
    },
  });

  const knownChapterIds = new Set(chaptersList.map((ch) => ch.id));
  const byChapter = new Map<string, Map<string, AutoPaperTypeBucket>>();
  const chapterTotal = new Map<string, number>();

  for (const q of questions) {
    const chId =
      q.chapterId && knownChapterIds.has(q.chapterId) ? q.chapterId : "__none__";
    chapterTotal.set(chId, (chapterTotal.get(chId) ?? 0) + 1);
    let bucketMap = byChapter.get(chId);
    if (!bucketMap) {
      bucketMap = new Map();
      byChapter.set(chId, bucketMap);
    }
    const meta = resolveTypeBucketMeta(q, linkedMap);
    const existing = bucketMap.get(meta.key);
    if (existing) {
      existing.count += 1;
      existing.totalMarks += clampItemMarks(q.marks);
    } else {
      bucketMap.set(meta.key, {
        ...meta,
        count: 1,
        totalMarks: clampItemMarks(q.marks),
      });
    }
  }

  const chapterOptions: AutoPaperChapterOption[] = chaptersList.map((ch) => ({
    id: ch.id,
    name: ch.title,
    nameBn: ch.titleBn,
    questionCount: chapterTotal.get(ch.id) ?? 0,
    typeBuckets: Array.from(byChapter.get(ch.id)?.values() ?? []).sort(
      (a, b) => b.count - a.count,
    ),
  }));

  if ((chapterTotal.get("__none__") ?? 0) > 0) {
    chapterOptions.push({
      id: "__none__",
      name: "Other / Unassigned Chapter",
      nameBn: "অন্যান্য / অধ্যায়বিহীন",
      questionCount: chapterTotal.get("__none__") ?? 0,
      typeBuckets: Array.from(byChapter.get("__none__")?.values() ?? []).sort(
        (a, b) => b.count - a.count,
      ),
    });
  }

  return {
    ok: true,
    isPrimary: false,
    paperType: paper.paperType as "CQ" | "MCQ" | "MIXED",
    chapters: chapterOptions,
    linkedTypes,
  };
}

export async function autoFillCurrentPaper(input: {
  paperId: string;
  source: AutoGenerateSource;
  strategy: AutoGenerateStrategy;
  chapterIds: string[];
  mode?: "all" | "mcq" | "mixed" | "custom";
  totalCount?: number;
  countScope?: AutoGenerateCountScope;
  customCounts?: Record<string, number>;
  primaryCounts?: Record<string, number>;
}): Promise<
  | { ok: true; added: number; items: PaperBuilderItem[] }
  | { ok: false; error: string }
> {
  const t = await getT();
  const opened = await openEditablePaperForAutoGen(input.paperId);
  if (!opened.ok) return { ok: false, error: opened.error };
  const { tenant, paper } = opened;
  if (!(await hasAutoGenerateAccess(tenant.institution.id))) {
    return {
      ok: false,
      error: "Your current plan does not include Auto Generate Paper.",
    };
  }

  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  const ownerClassId = await curriculumOwnerClassId(paper.classId);
  const classIds = await curriculumClassIds(paper.classId);
  const isPrimaryPaper =
    paper.paperType === "MIXED" && isPrimaryLevel(paper.class.level);
  const srcFilter = sourceWhereFilter(input.source, tenant.institution.id);

  const existingItems = await db.paperItem.findMany({
    where: { paperId: paper.id },
    orderBy: { position: "asc" },
    select: {
      questionId: true,
      position: true,
      marks: true,
      snapshot: true,
    },
  });

  const startPos =
    input.strategy === "replace"
      ? 0
      : existingItems.reduce((m, it) => Math.max(m, it.position), -1) + 1;

  const newRows: {
    paperId: string;
    questionId: string;
    position: number;
    marks: number;
    snapshot: Prisma.InputJsonValue;
  }[] = [];

  if (isPrimaryPaper) {
    const classSubject = await db.classSubject.findFirst({
      where: { classId: ownerClassId, subjectId: paper.subjectId, isActive: true },
      select: {
        id: true,
        classId: true,
        subjectId: true,
        chapters: { select: { id: true } },
      },
    });
    if (!classSubject) {
      return { ok: false, error: t("Subject not found.") };
    }
    const knownChapterIds = new Set(classSubject.chapters.map((c) => c.id));

    const rawLinkedTypes = await sectionTypesForClassSubject(
      paper.classId,
      paper.subjectId,
    );
    const typeMetaByKey = new Map(rawLinkedTypes.map((st) => [st.key, st]));

    const groupRows = await db.question.findMany({
      where: {
        deletedAt: null,
        unlisted: false,
        type: "GROUP",
        classId: { in: classIds },
        subjectId: paper.subjectId,
        groupKind: { not: null },
        ...srcFilter,
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true, groupKind: true, language: true, payload: true },
    });

    // Exclude prompts already present in the paper when appending
    const usedPrompts = new Set<string>();
    if (input.strategy === "append") {
      for (const existing of existingItems) {
        const snap = existing.snapshot as { payload?: unknown } | null;
        const parsed = parseQuestionPayload(snap?.payload);
        if (parsed && isGroupPayload(parsed)) {
          for (const it of parsed.items) {
            const norm = normalizeForCompare(it.prompt);
            if (norm) usedPrompts.add(`${parsed.groupKind}:${norm}`);
          }
        }
      }
    }

    const filterChapters = new Set(input.chapterIds.filter(Boolean));
    const includeUnassigned =
      filterChapters.size === 0 || filterChapters.has("__none__");

    const poolByKind = new Map<string, GroupItem[]>();
    const langByKind = new Map<string, "BN" | "EN" | "MIXED">();
    const seen = new Set<string>();

    for (const row of groupRows) {
      if (!row.groupKind) continue;
      const payload = parseQuestionPayload(row.payload);
      if (!payload || !isGroupPayload(payload)) continue;
      if (!langByKind.has(row.groupKind)) {
        langByKind.set(
          row.groupKind,
          row.language === "EN" || row.language === "MIXED" ? row.language : "BN",
        );
      }
      const list = poolByKind.get(row.groupKind) ?? [];
      poolByKind.set(row.groupKind, list);

      payload.items.forEach((item, idx) => {
        if (filterChapters.size > 0) {
          const isKnownChapter =
            Boolean(item.chapterId) && knownChapterIds.has(item.chapterId!);
          if (isKnownChapter) {
            if (!filterChapters.has(item.chapterId!)) return;
          } else if (!includeUnassigned) {
            return;
          }
        }
        const norm = normalizeForCompare(item.prompt);
        const key = `${row.groupKind}:${norm || `${row.id}:${idx}`}`;
        if (seen.has(key) || usedPrompts.has(key)) return;
        seen.add(key);
        list.push(item);
      });
    }

    const wantedEntries = Object.entries(input.primaryCounts ?? {})
      .map(([key, count]) => [key, Math.min(MAX_GROUP_ITEMS, Math.max(0, Math.round(count || 0)))] as const)
      .filter(([, count]) => count > 0);

    if (wantedEntries.length === 0) {
      return { ok: false, error: t("Choose at least one section to add.") };
    }

    let pos = startPos;
    for (const [groupKind, wanted] of wantedEntries) {
      const pool = poolByKind.get(groupKind) ?? [];
      if (pool.length === 0) continue;
      const picked = shuffle(pool).slice(0, wanted);
      if (picked.length === 0) continue;

      const meta = typeMetaByKey.get(groupKind);
      const def = groupKindDef(groupKind);
      const shape: GroupShape =
        meta && isGroupShape(meta.shape)
          ? meta.shape
          : def?.shape ?? "pair";
      const payload = parseQuestionPayload({
        groupKind,
        items: picked,
        perItemMarks: meta?.perItemMarks ?? def?.perItemMarks ?? 1,
        choose: null,
        shape,
        label: meta?.label ?? def?.label ?? groupKind,
        labelBn: meta?.labelBn ?? def?.labelBn ?? groupKind,
        defaultInstruction: meta?.instruction ?? def?.instruction ?? "",
        defaultInstructionBn: meta?.instructionBn ?? def?.instructionBn ?? "",
      });
      if (!payload || !isGroupPayload(payload)) continue;

      const marks = clampItemMarks(sectionMarks(payload));
      const created = await db.question.create({
        data: {
          institutionId: tenant.institution.id,
          classId: paper.classId,
          subjectId: paper.subjectId,
          classSubjectId: classSubject.id,
          type: "GROUP",
          status: "DRAFT",
          language: langByKind.get(groupKind) ?? "BN",
          marks,
          payload: payload as unknown as Prisma.InputJsonValue,
          groupKind,
          searchText: buildSearchText("GROUP", payload),
          fingerprint: buildFingerprint("GROUP", payload),
          source: null,
          createdById: tenant.user.id,
          unlisted: true,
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
      const snapshot = buildQuestionSnapshot(created);
      if (!snapshot) continue;
      newRows.push({
        paperId: paper.id,
        questionId: created.id,
        position: pos++,
        marks,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
      });
    }

    if (newRows.length === 0) {
      return {
        ok: false,
        error: t("Not enough matching questions for the selected options."),
      };
    }
  } else {
    // 6–12 (or CQ/MCQ paper)
    const totalCount = Math.min(Math.max(Math.round(input.totalCount || 1), 1), 100);
    const mode = input.mode ?? (paper.paperType === "MCQ" ? "mcq" : "all");
    const typeFilter: Prisma.EnumQuestionTypeFilter<"Question"> | "MCQ" =
      paper.paperType === "MCQ" ? "MCQ" : { in: ["MCQ", "CQ"] };

    const selectedChapters = Array.from(new Set(input.chapterIds)).filter(Boolean);
    const includeNullChapter = selectedChapters.includes("__none__");
    const realChapterIds = selectedChapters.filter((id) => id !== "__none__");

    const chapterWhere: Prisma.QuestionWhereInput =
      selectedChapters.length === 0
        ? {}
        : includeNullChapter && realChapterIds.length > 0
          ? { OR: [{ chapterId: { in: realChapterIds } }, { chapterId: null }] }
          : includeNullChapter
            ? { chapterId: null }
            : { chapterId: { in: realChapterIds } };

    const existingIds =
      input.strategy === "append"
        ? new Set(existingItems.map((it) => it.questionId))
        : new Set<string>();

    const allCandidates = await db.question.findMany({
      where: {
        deletedAt: null,
        unlisted: false,
        classId: { in: classIds },
        subjectId: paper.subjectId,
        type: typeFilter,
        AND: [srcFilter, chapterWhere],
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
        questionTypeKey: true,
        sourceType: true,
      },
    });

    const candidates = allCandidates.filter((q) => !existingIds.has(q.id));
    if (candidates.length === 0) {
      return {
        ok: false,
        error: t("No questions found in the selected chapters."),
      };
    }

    const getKey = (q: (typeof candidates)[number]) =>
      q.questionTypeKey?.trim() || q.sourceType?.trim() || q.type;

    let picked = pickQuestionsWithScope(
      candidates,
      mode,
      totalCount,
      input.countScope ?? "total",
      selectedChapters,
      input.customCounts,
    );

    const maxAllowed =
      input.strategy === "replace"
        ? MAX_PAPER_ITEMS
        : Math.max(0, MAX_PAPER_ITEMS - existingItems.length);
    picked = picked.slice(0, maxAllowed);

    if (picked.length === 0) {
      return {
        ok: false,
        error: t("Not enough matching questions for the selected options."),
      };
    }

    // Group picked questions contiguously (MCQ first, then others)
    const keyOrder: string[] = [];
    const grouped = new Map<string, typeof candidates>();
    for (const q of picked) {
      const k = getKey(q);
      if (!grouped.has(k)) {
        grouped.set(k, []);
        keyOrder.push(k);
      }
      grouped.get(k)!.push(q);
    }
    keyOrder.sort((a, b) => {
      const aMcq = grouped.get(a)?.[0]?.type === "MCQ" ? 0 : 1;
      const bMcq = grouped.get(b)?.[0]?.type === "MCQ" ? 0 : 1;
      return aMcq - bMcq;
    });
    const ordered = keyOrder.flatMap((k) => grouped.get(k)!);

    let pos = startPos;
    for (const q of ordered) {
      const snapshot = buildQuestionSnapshot(q);
      if (!snapshot) continue;
      newRows.push({
        paperId: paper.id,
        questionId: q.id,
        position: pos++,
        marks: clampItemMarks(q.marks),
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
      });
    }
  }

  const nextTotalMarks =
    (input.strategy === "replace"
      ? 0
      : existingItems.reduce((sum, it) => sum + (it.marks ?? 0), 0)) +
    newRows.reduce((sum, row) => sum + row.marks, 0);

  await db.$transaction(async (tx) => {
    if (input.strategy === "replace") {
      await tx.paperItem.deleteMany({ where: { paperId: paper.id } });
      await tx.paperSection.deleteMany({ where: { paperId: paper.id } });
    }
    if (newRows.length > 0) {
      await tx.paperItem.createMany({ data: newRows });
    }
    await tx.paper.update({
      where: { id: paper.id },
      data: {
        totalMarks: nextTotalMarks,
        status: "IN_PROGRESS",
        updatedById: tenant.user.id,
      },
    });
  });

  await recordAudit({
    action: "paper.questions.added",
    entityType: "Paper",
    entityId: paper.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      autoGenerated: true,
      strategy: input.strategy,
      source: input.source,
      added: newRows.length,
    },
  });

  const refreshed = await db.paper.findFirst({
    where: { id: paper.id },
    select: {
      items: {
        orderBy: { position: "asc" },
        select: {
          questionId: true,
          marks: true,
          snapshot: true,
          sectionId: true,
          question: {
            select: {
              id: true,
              deletedAt: true,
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
      },
    },
  });

  revalidatePath(`/papers/${paper.id}/edit`);
  return {
    ok: true,
    added: newRows.length,
    items: toBuilderItems(refreshed?.items ?? []),
  };
}
