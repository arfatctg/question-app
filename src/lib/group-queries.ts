import { db } from "@/lib/db";
import type { VerticalMath, WritingGrid } from "@/lib/group-kinds";
import {
  isGroupPayload,
  normalizeForCompare,
  parseQuestionPayload,
} from "@/lib/questions";
import { curriculumClassIds } from "@/lib/taxonomy-alias";

/** One pickable item: an item already saved in one of the school's sections. */
export type GroupPoolItem = {
  /** Stable key for React and selection state. */
  key: string;
  questionId: string;
  prompt: string;
  answer: string;
  imageUrls?: string[];
  verticalMath?: VerticalMath;
  writingGrid?: WritingGrid;
  options?: string[];
  correctIndex?: number;
  chapterId?: string;
  bank: "global" | "library";
};

/** Items of one section kind, de-duplicated across every saved section. */
export type GroupPool = Record<string, GroupPoolItem[]>;

export const EMPTY_GROUP_POOL: GroupPool = {};

/**
 * Every item available to the builder for this class·subject, grouped by
 * section kind: the school's own saved sections plus the platform's published
 * primary sections. Builder sections are stored as unlisted GROUP questions,
 * so this is what the picker lists without a separate item bank.
 */
export async function loadGroupPool(input: {
  institutionId: string;
  classId: string;
  subjectId: string;
}): Promise<GroupPool> {
  const classIds = await curriculumClassIds(input.classId);
  const rows = await db.question.findMany({
    where: {
      deletedAt: null,
      type: "GROUP",
      classId: { in: classIds },
      subjectId: input.subjectId,
      groupKind: { not: null },
      OR: [
        { institutionId: null, status: "PUBLISHED" },
        { institutionId: input.institutionId },
      ],
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, institutionId: true, groupKind: true, payload: true },
  });

  const pool: GroupPool = {};
  const seen = new Map<string, GroupPoolItem>();
  for (const row of rows) {
    if (!row.groupKind) continue;
    const payload = parseQuestionPayload(row.payload);
    if (!payload || !isGroupPayload(payload)) continue;

    const items = (pool[row.groupKind] ??= []);
    payload.items.forEach((item, index) => {
      const normalized = normalizeForCompare(item.prompt);
      const imgs = [
        ...(item.imageUrls ?? []),
        ...(item.imageUrl && !(item.imageUrls ?? []).includes(item.imageUrl)
          ? [item.imageUrl]
          : []),
      ];
      if (!normalized && imgs.length === 0 && !item.verticalMath && !item.writingGrid) {
        return;
      }
      const key = `${row.groupKind}:${normalized || `${row.id}:${index}`}`;
      const existing = seen.get(key);
      if (existing) {
        if (!existing.imageUrls?.length && imgs.length > 0) {
          existing.imageUrls = imgs;
        }
        if (!existing.verticalMath && item.verticalMath) {
          existing.verticalMath = item.verticalMath;
        }
        if (!existing.writingGrid && item.writingGrid) {
          existing.writingGrid = item.writingGrid;
        }
        return;
      }
      const entry: GroupPoolItem = {
        key: `${row.id}:${index}`,
        questionId: row.id,
        prompt: item.prompt,
        answer: item.answer ?? "",
        bank: row.institutionId ? "library" : "global",
        ...(imgs.length > 0 ? { imageUrls: imgs } : {}),
        ...(item.verticalMath ? { verticalMath: item.verticalMath } : {}),
        ...(item.writingGrid ? { writingGrid: item.writingGrid } : {}),
        ...(item.options ? { options: item.options } : {}),
        ...(typeof item.correctIndex === "number"
          ? { correctIndex: item.correctIndex }
          : {}),
        ...(item.chapterId ? { chapterId: item.chapterId } : {}),
      };
      seen.set(key, entry);
      items.push(entry);
    });
  }

  return pool;
}
