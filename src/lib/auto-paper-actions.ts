"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { groupKindDef, SHAPE_STORAGE_TYPE } from "@/lib/group-kinds";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { buildQuestionSnapshot } from "@/lib/paper-queries";
import { clampItemMarks } from "@/lib/paper-utils";
import { PERMISSIONS } from "@/lib/permissions";
import { consumePaperCredit, paperCapacity } from "@/lib/quota";
import { sectionTypesForClassSubject } from "@/lib/section-types";
import { curriculumClassIds, curriculumOwnerClassId } from "@/lib/taxonomy-alias";
import { can, requireTenant } from "@/lib/tenant";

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
): Promise<AutoPaperSubjectOption[]> {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.paperCreate)) return [];

  const ownerClassId = await curriculumOwnerClassId(classId);
  const classIds = await curriculumClassIds(classId);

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
): Promise<AutoPaperChaptersResult> {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.paperCreate)) {
    return { chapters: [], linkedTypes: [] };
  }

  const ownerClassId = await curriculumOwnerClassId(classId);
  const classIds = await curriculumClassIds(classId);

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
  customCounts?: Record<string, number>;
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

  const typeFilter: Prisma.EnumQuestionTypeFilter<"Question"> | "MCQ" | "CQ" =
    effectiveRequestedPaperType === "MCQ"
      ? "MCQ"
      : effectiveRequestedPaperType === "CQ"
        ? "CQ"
        : { in: ["MCQ", "CQ"] };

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
    let picked: typeof candidates = [];

    if (input.mode === "mcq") {
      const mcqs = shuffle(candidates.filter((q) => q.type === "MCQ"));
      picked = mcqs.slice(0, totalCount);
    } else if (input.mode === "custom") {
      const counts = input.customCounts ?? {};
      const byKey = new Map<string, typeof candidates>();
      for (const q of candidates) {
        const k = getKey(q);
        const list = byKey.get(k);
        if (list) list.push(q);
        else byKey.set(k, [q]);
      }
      for (const [k, rawWanted] of Object.entries(counts)) {
        const wanted = Math.max(0, Math.round(rawWanted || 0));
        if (wanted === 0) continue;
        const pool = shuffle(byKey.get(k) ?? []);
        picked.push(...pool.slice(0, wanted));
      }
    } else if (input.mode === "mixed") {
      const byKey = new Map<string, typeof candidates>();
      for (const q of candidates) {
        const k = getKey(q);
        const list = byKey.get(k);
        if (list) list.push(q);
        else byKey.set(k, [q]);
      }
      const keys = Array.from(byKey.keys());
      const shuffledPools = new Map(
        keys.map((k) => [k, shuffle(byKey.get(k) ?? [])]),
      );
      let remaining = totalCount;
      let round = 0;
      while (remaining > 0) {
        let addedInRound = false;
        for (const k of keys) {
          if (remaining <= 0) break;
          const pool = shuffledPools.get(k)!;
          if (round < pool.length) {
            picked.push(pool[round]);
            remaining -= 1;
            addedInRound = true;
          }
        }
        if (!addedInRound) break;
        round += 1;
      }
    } else {
      // "all" -> random across all candidates in natural chapter distribution
      picked = shuffle(candidates).slice(0, totalCount);
    }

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

    const hasMcq = ordered.some((q) => q.type === "MCQ");
    const hasCq = ordered.some((q) => q.type === "CQ");
    const effectivePaperType: "CQ" | "MCQ" | "MIXED" =
      cls.level <= 5
        ? "MIXED"
        : hasMcq && hasCq
          ? "MIXED"
          : hasMcq
            ? "MCQ"
            : "CQ";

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
