import type {
  PaperType,
  PermissionScope,
  Prisma,
  QuestionType,
} from "@prisma/client";
import { db } from "@/lib/db";
import type { ExamViewer } from "@/lib/exam-access";
import {
  parseQuestionPayload,
  payloadExcerpt,
  type QuestionPayload,
} from "@/lib/questions";
import { clampItemMarks } from "@/lib/paper-utils";
import { curriculumClassIds } from "@/lib/taxonomy-alias";
import {
  parsePaperSnapshot,
  type PaperBuilderItem,
  type PaperQuestionSearchItem,
  type PaperQuestionSearchResponse,
  type PaperQuestionSnapshot,
} from "@/lib/paper-types";

export const PAPER_SEARCH_PAGE_SIZE = 20;

/**
 * Global questions are always readable once published. Institution questions
 * follow the viewer's question scope, so a teacher on OWN never sees another
 * teacher's bank entries.
 */
export function questionVisibilityWhere(
  viewer: ExamViewer,
  scope: PermissionScope | null,
  institutionId: string,
): Prisma.QuestionWhereInput {
  const ownFilter =
    !scope || scope === "ALL" ? {} : { createdById: viewer.userId };
  return {
    OR: [
      { institutionId: null, status: "PUBLISHED" },
      {
        institutionId,
        status: { in: ["PUBLISHED", "DRAFT"] },
        ...ownFilter,
      },
    ],
  };
}

export function buildQuestionSnapshot(
  question: {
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
    questionTypeKey?: string | null;
    sourceType?: string | null;
  },
): PaperQuestionSnapshot | null {
  const payload = parseQuestionPayload(question.payload);
  if (!payload) return null;
  return {
    questionId: question.id,
    type: question.type,
    language: question.language,
    marks: question.marks,
    payload,
    questionTypeKey: question.questionTypeKey ?? null,
    sourceType: question.sourceType ?? null,
    fingerprint: question.fingerprint,
    source: question.source,
    version: question.version,
    classId: question.classId,
    subjectId: question.subjectId,
    classSubjectId: question.classSubjectId,
    chapterId: question.chapterId,
    lessonId: question.lessonId,
    institutionId: question.institutionId,
    createdById: question.createdById,
    capturedAt: new Date().toISOString(),
  };
}

const searchSelect = {
  id: true,
  type: true,
  language: true,
  marks: true,
  status: true,
  payload: true,
  institutionId: true,
  createdById: true,
  fingerprint: true,
  source: true,
  sourceType: true,
  questionTypeKey: true,
  isBoardQuestion: true,
  boardName: true,
  boardYear: true,
  examLevel: true,
  version: true,
  classId: true,
  subjectId: true,
  classSubjectId: true,
  chapterId: true,
  lessonId: true,
  updatedAt: true,
  lesson: { select: { title: true } },
  chapter: { select: { title: true } },
  _count: { select: { media: true } },
} satisfies Prisma.QuestionSelect;

type SearchRow = Prisma.QuestionGetPayload<{ select: typeof searchSelect }>;

function toSearchItem(row: SearchRow): PaperQuestionSearchItem | null {
  const payload: QuestionPayload | null = parseQuestionPayload(row.payload);
  if (!payload) return null;
  return {
    id: row.id,
    type: row.type,
    language: row.language,
    marks: row.marks,
    status: row.status,
    payload,
    institutionId: row.institutionId,
    createdById: row.createdById,
    fingerprint: row.fingerprint,
    source: row.source,
    version: row.version,
    classId: row.classId,
    subjectId: row.subjectId,
    classSubjectId: row.classSubjectId,
    chapterId: row.chapterId,
    lessonId: row.lessonId,
    lessonTitle: row.lesson?.title ?? null,
    chapterTitle: row.chapter?.title ?? null,
    updatedAt: row.updatedAt.toISOString(),
    excerpt: payloadExcerpt(payload, 140),
    sourceType: row.sourceType,
    questionTypeKey: row.questionTypeKey,
    isBoardQuestion: row.isBoardQuestion,
    boardName: row.boardName,
    boardYear: row.boardYear,
    examLevel: row.examLevel,
    hasMedia: row._count.media > 0,
  };
}

export function encodeQuestionCursor(updatedAt: Date, id: string) {
  return `${updatedAt.toISOString()}_${id}`;
}

export function decodeQuestionCursor(cursor: string) {
  const separator = cursor.indexOf("_");
  if (separator < 0) return null;
  const at = new Date(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (!id || Number.isNaN(at.getTime())) return null;
  return { at, id };
}

export async function searchPaperQuestions(input: {
  viewer: ExamViewer;
  questionScope: PermissionScope | null;
  institutionId: string;
  paperClassId: string;
  paperSubjectId: string;
  paperType: PaperType;
  q?: string;
  chapterId?: string | null;
  questionTypeKey?: string | null;
  sourceType?: string | null;
  bank?: "all" | "global" | "board" | "library";
  boardName?: string | null;
  boardYear?: number | null;
  cursor?: string | null;
}): Promise<PaperQuestionSearchResponse> {
  const needle = input.q?.trim().slice(0, 120) ?? "";
  const cursor = input.cursor ? decodeQuestionCursor(input.cursor) : null;
  // Questions of a class that shares its curriculum are stored against the
  // owner, so search the whole group.
  const classIds = await curriculumClassIds(input.paperClassId);

  const ownFilter =
    !input.questionScope || input.questionScope === "ALL"
      ? {}
      : { createdById: input.viewer.userId };
  const bankVisibility: Prisma.QuestionWhereInput =
    input.bank === "board"
      ? {
          institutionId: null,
          status: "PUBLISHED",
          isBoardQuestion: true,
          ...(input.boardName ? { boardName: input.boardName } : {}),
          ...(input.boardYear ? { boardYear: input.boardYear } : {}),
        }
      : input.bank === "global"
        ? { institutionId: null, status: "PUBLISHED" }
        : input.bank === "library"
          ? {
              institutionId: input.institutionId,
              status: { in: ["PUBLISHED", "DRAFT"] },
              ...ownFilter,
            }
          : questionVisibilityWhere(
              input.viewer,
              input.questionScope,
              input.institutionId,
            );

  const filters: Prisma.QuestionWhereInput[] = [bankVisibility];
  if (cursor) {
    filters.push({
      OR: [
        { updatedAt: { lt: cursor.at } },
        { updatedAt: cursor.at, id: { lt: cursor.id } },
      ],
    });
  }

  // MIXED and CQ papers accept both storage types — a CQ paper prints its MCQs
  // as their own section. An MCQ paper stays MCQ-only.
  const typeFilter: Prisma.EnumQuestionTypeFilter<"Question"> | QuestionType =
    input.paperType === "MCQ" ? "MCQ" : { in: ["MCQ", "CQ"] };

  const rows = await db.question.findMany({
    where: {
      deletedAt: null,
      unlisted: false,
      type: typeFilter,
      classId: { in: classIds },
      subjectId: input.paperSubjectId,
      ...(input.chapterId ? { chapterId: input.chapterId } : {}),
      ...(input.questionTypeKey ? { questionTypeKey: input.questionTypeKey } : {}),
      ...(input.sourceType ? { sourceType: input.sourceType } : {}),
      ...(needle ? { searchText: { contains: needle, mode: "insensitive" } } : {}),
      AND: filters,
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: PAPER_SEARCH_PAGE_SIZE + 1,
    select: searchSelect,
  });

  const hasMore = rows.length > PAPER_SEARCH_PAGE_SIZE;
  const page = hasMore ? rows.slice(0, PAPER_SEARCH_PAGE_SIZE) : rows;
  const items = page
    .map(toSearchItem)
    .filter((item): item is PaperQuestionSearchItem => Boolean(item));
  const last = page[page.length - 1];

  return {
    items,
    nextCursor:
      hasMore && last ? encodeQuestionCursor(last.updatedAt, last.id) : null,
  };
}

export function toBuilderItems(
  items: {
    questionId: string;
    marks: number | null;
    snapshot: Prisma.JsonValue | null;
    question: {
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
      questionTypeKey?: string | null;
      sourceType?: string | null;
    };
  }[],
): PaperBuilderItem[] {
  const result: PaperBuilderItem[] = [];
  for (const item of items) {
    const parsed = item.snapshot ? parsePaperSnapshot(item.snapshot) : null;
    const snapshot =
      (parsed ? withQuestionTypeKeys(parsed, item.question) : null) ??
      buildQuestionSnapshot(item.question);
    if (!snapshot) continue;
    result.push({
      questionId: item.questionId,
      marks: clampItemMarks(item.marks ?? snapshot.marks),
      snapshot,
    });
  }
  return result;
}

/**
 * Older stored snapshots predate the type keys. The joined question row
 * backfills them on read (and they are written back on the next save), so a
 * legacy paper groups by type as soon as it is opened.
 */
export function withQuestionTypeKeys(
  snapshot: PaperQuestionSnapshot,
  question: { questionTypeKey?: string | null; sourceType?: string | null },
): PaperQuestionSnapshot {
  const questionTypeKey =
    snapshot.questionTypeKey ?? question.questionTypeKey ?? null;
  const sourceType = snapshot.sourceType ?? question.sourceType ?? null;
  if (
    questionTypeKey === snapshot.questionTypeKey &&
    sourceType === snapshot.sourceType
  ) {
    return snapshot;
  }
  return { ...snapshot, questionTypeKey, sourceType };
}
