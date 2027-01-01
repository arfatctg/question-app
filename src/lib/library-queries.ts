import type {
  PermissionScope,
  Prisma,
  QuestionDifficulty,
  QuestionStatus,
  QuestionType,
} from "@prisma/client";
import { parseBoardYearParam } from "@/lib/board-questions";
import { db } from "@/lib/db";
import { decodeQuestionCursor, encodeQuestionCursor } from "@/lib/paper-queries";
import {
  parseQuestionTypeFilter,
  splitQuestionTypeFacets,
} from "@/lib/question-type-filter";
import { curriculumClassIds } from "@/lib/taxonomy-alias";
import {
  parseQuestionPayload,
  payloadExcerpt,
  type QuestionPayload,
} from "@/lib/questions";

export const LIBRARY_PAGE_SIZE = 12;

export type LibraryOrigin = "mine" | "forked" | "global" | "board";

export type LibraryFilters = {
  type: QuestionType;
  classId: string;
  subjectId: string;
  lessonId: string;
  questionTypeKey: string;
  sourceType: string;
  difficulty: QuestionDifficulty | "";
  origin: LibraryOrigin;
  boardName?: string;
  boardYear?: string;
  from: string;
  to: string;
  q: string;
  trash: boolean;
};

export type LibraryMedia = { url: string; mimeType: string };

export type LibraryQuestionItem = {
  id: string;
  type: QuestionType;
  status: QuestionStatus;
  language: "BN" | "EN" | "MIXED";
  difficulty: QuestionDifficulty | null;
  marks: number | null;
  payload: QuestionPayload;
  excerpt: string;
  source: string | null;
  /** The registry type key (e.g. gap_fill_passage), when the row has one. */
  questionTypeKey: string | null;
  /** The imported Bengali type name (মেডহাবি), when the row came from there. */
  sourceType: string | null;
  isBoardQuestion: boolean;
  boardName: string | null;
  boardYear: number | null;
  examLevel: string | null;
  version: number;
  originQuestionId: string | null;
  institutionId: string | null;
  isGlobal: boolean;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  chapterId: string | null;
  chapterTitle: string | null;
  lessonId: string | null;
  lessonTitle: string | null;
  createdById: string | null;
  createdByName: string | null;
  paperCount: number;
  media: LibraryMedia[];
  createdAt: string;
  updatedAt: string;
};

export type LibraryPage = {
  items: LibraryQuestionItem[];
  nextCursor: string | null;
  total: number;
};

const librarySelect = {
  id: true,
  institutionId: true,
  classId: true,
  subjectId: true,
  chapterId: true,
  lessonId: true,
  type: true,
  status: true,
  language: true,
  difficulty: true,
  marks: true,
  payload: true,
  source: true,
  questionTypeKey: true,
  sourceType: true,
  isBoardQuestion: true,
  boardName: true,
  boardYear: true,
  examLevel: true,
  originQuestionId: true,
  version: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  class: { select: { name: true } },
  subject: { select: { name: true } },
  chapter: { select: { title: true } },
  lesson: { select: { title: true } },
  createdBy: { select: { name: true } },
  media: {
    orderBy: { order: "asc" },
    select: { media: { select: { url: true, mimeType: true } } },
  },
  _count: { select: { paperItems: true } },
} satisfies Prisma.QuestionSelect;

type LibraryRow = Prisma.QuestionGetPayload<{ select: typeof librarySelect }>;

function toItem(row: LibraryRow): LibraryQuestionItem | null {
  const payload = parseQuestionPayload(row.payload);
  if (!payload) return null;
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    language: row.language,
    difficulty: row.difficulty,
    marks: row.marks,
    payload,
    excerpt: payloadExcerpt(payload, 220),
    source: row.source,
    questionTypeKey: row.questionTypeKey,
    sourceType: row.sourceType,
    isBoardQuestion: row.isBoardQuestion,
    boardName: row.boardName,
    boardYear: row.boardYear,
    examLevel: row.examLevel,
    version: row.version,
    originQuestionId: row.originQuestionId,
    institutionId: row.institutionId,
    isGlobal: row.institutionId === null,
    classId: row.classId,
    className: row.class.name,
    subjectId: row.subjectId,
    subjectName: row.subject.name,
    chapterId: row.chapterId,
    chapterTitle: row.chapter?.title ?? null,
    lessonId: row.lessonId,
    lessonTitle: row.lesson?.title ?? null,
    createdById: row.createdById,
    createdByName: row.createdBy?.name ?? null,
    paperCount: row._count.paperItems,
    media: row.media.map((link) => link.media),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function ownScopeFilter(userId: string, scope: PermissionScope | null) {
  return !scope || scope === "ALL" ? {} : { createdById: userId };
}

/**
 * Library scope: the institution's own questions by default, optionally the
 * published global bank, or the institution's custom copies.
 */
export type LibraryWhereInput = {
  institutionId: string;
  userId: string;
  questionScope: PermissionScope | null;
  filters: LibraryFilters;
};

export function libraryWhere(
  input: LibraryWhereInput,
): Prisma.QuestionWhereInput {
  const { institutionId, userId, questionScope, filters } = input;
  const own = ownScopeFilter(userId, questionScope);

  let origin: Prisma.QuestionWhereInput;
  if (filters.trash) {
    origin = { institutionId, ...own };
  } else if (filters.origin === "board") {
    const parsedYear = parseBoardYearParam(filters.boardYear);
    origin = {
      institutionId: null,
      status: "PUBLISHED",
      isBoardQuestion: true,
      ...(filters.boardName ? { boardName: filters.boardName } : {}),
      ...(parsedYear ? { boardYear: parsedYear } : {}),
    };
  } else if (filters.origin === "global") {
    origin = { institutionId: null, status: "PUBLISHED" };
  } else if (filters.origin === "forked") {
    origin = { institutionId, originQuestionId: { not: null }, ...own };
  } else {
    origin = { institutionId, ...own };
  }

  const where: Prisma.QuestionWhereInput = {
    ...origin,
    type: filters.type,
    // Scanned paper-only questions stay out of the library until revealed.
    unlisted: false,
    deletedAt: filters.trash ? { not: null } : null,
  };

  if (filters.classId) where.classId = filters.classId;
  if (filters.subjectId) where.subjectId = filters.subjectId;
  if (filters.lessonId) where.lessonId = filters.lessonId;
  if (filters.questionTypeKey) where.questionTypeKey = filters.questionTypeKey;
  if (filters.sourceType) where.sourceType = filters.sourceType;
  if (filters.difficulty) where.difficulty = filters.difficulty;
  if (filters.q) {
    where.searchText = { contains: filters.q, mode: "insensitive" };
  }

  const from = parseDay(filters.from);
  const to = parseDay(filters.to, true);
  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }

  return where;
}

/**
 * A class that shares another class's curriculum must see the owner's
 * questions, so its filter expands to the whole group.
 */
export async function resolveLibraryWhere(
  input: LibraryWhereInput,
): Promise<Prisma.QuestionWhereInput> {
  const where = libraryWhere(input);
  if (input.filters.classId) {
    const classIds = await curriculumClassIds(input.filters.classId);
    if (classIds.length > 1) where.classId = { in: classIds };
  }
  return where;
}

function parseDay(value: string, endOfDay = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function listLibraryQuestions(input: {
  institutionId: string;
  userId: string;
  questionScope: PermissionScope | null;
  filters: LibraryFilters;
  cursor?: string | null;
  limit?: number;
}): Promise<LibraryPage> {
  const limit = Math.min(Math.max(input.limit ?? LIBRARY_PAGE_SIZE, 1), 40);
  const where = await resolveLibraryWhere(input);
  const cursor = input.cursor ? decodeQuestionCursor(input.cursor) : null;

  const pageWhere: Prisma.QuestionWhereInput = cursor
    ? {
        AND: [
          where,
          {
            OR: [
              { updatedAt: { lt: cursor.at } },
              { updatedAt: cursor.at, id: { lt: cursor.id } },
            ],
          },
        ],
      }
    : where;

  const [rows, total] = await Promise.all([
    db.question.findMany({
      where: pageWhere,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: librarySelect,
    }),
    db.question.count({ where }),
  ]);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page
      .map(toItem)
      .filter((item): item is LibraryQuestionItem => Boolean(item)),
    nextCursor:
      hasMore && last ? encodeQuestionCursor(last.updatedAt, last.id) : null,
    total,
  };
}

/**
 * Distinct question types available under the current filters, so the
 * type filter only offers values that can return something.
 */
export async function listLibraryQuestionTypes(input: {
  institutionId: string;
  userId: string;
  questionScope: PermissionScope | null;
  filters: LibraryFilters;
}): Promise<{ keys: string[]; sourceTypes: string[] }> {
  const where = await resolveLibraryWhere({
    ...input,
    filters: { ...input.filters, questionTypeKey: "", sourceType: "" },
  });
  const groups = await db.question.groupBy({
    by: ["questionTypeKey", "sourceType"],
    where,
  });
  return splitQuestionTypeFacets(groups);
}

export function emptyLibraryFilters(type: QuestionType = "MCQ"): LibraryFilters {
  return {
    type,
    classId: "",
    subjectId: "",
    lessonId: "",
    questionTypeKey: "",
    sourceType: "",
    difficulty: "",
    origin: "mine",
    boardName: "",
    boardYear: "",
    from: "",
    to: "",
    q: "",
    trash: false,
  };
}

export function parseLibraryFilters(
  search: Record<string, string | string[] | undefined>,
): LibraryFilters {
  const pick = (key: string) => {
    const value = search[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const type = pick("type").toUpperCase() === "CQ" ? "CQ" : "MCQ";
  const originRaw = pick("origin");
  const origin: LibraryOrigin =
    originRaw === "global" || originRaw === "forked" || originRaw === "board"
      ? originRaw
      : "mine";
  const difficultyRaw = pick("difficulty").toUpperCase();
  const difficulty =
    difficultyRaw === "EASY" || difficultyRaw === "MEDIUM" || difficultyRaw === "HARD"
      ? (difficultyRaw as QuestionDifficulty)
      : "";
  const questionType = pick("questionType");
  const pickedType = questionType
    ? parseQuestionTypeFilter(questionType)
    : { questionTypeKey: "", sourceType: pick("sourceType").slice(0, 80) };

  return {
    type,
    classId: pick("classId"),
    subjectId: pick("subjectId"),
    lessonId: pick("lessonId"),
    questionTypeKey: pickedType.questionTypeKey,
    sourceType: pickedType.sourceType,
    difficulty,
    origin,
    boardName: pick("boardName").slice(0, 60),
    boardYear: pick("boardYear").slice(0, 10),
    from: pick("from"),
    to: pick("to"),
    q: pick("q").slice(0, 120),
    trash: pick("trash") === "1",
  };
}
