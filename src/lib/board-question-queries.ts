import type { Prisma, QuestionType } from "@prisma/client";
import { parseBoardYearParam } from "@/lib/board-questions";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { decodeQuestionCursor, encodeQuestionCursor } from "@/lib/paper-queries";
import { parseQuestionPayload, type QuestionPayload } from "@/lib/questions";
import { curriculumClassIds } from "@/lib/taxonomy-alias";

export const BOARD_PAGE_SIZE = 20;
export const PAPER_PAGE_SIZE = 18;

export type BoardSourceScope = "all" | "board" | "test";

export type BoardQuestionFilters = {
  classId: string;
  subjectId: string;
  chapterId: string;
  boardName: string;
  boardYear: string;
  type: "" | "MCQ" | "CQ";
  sourceScope: BoardSourceScope;
  q: string;
};

export type BoardQuestionItem = {
  id: string;
  type: QuestionType;
  language: "BN" | "EN" | "MIXED";
  marks: number | null;
  payload: QuestionPayload;
  source: string | null;
  questionTypeKey: string | null;
  sourceType: string | null;
  boardName: string | null;
  boardYear: number | null;
  examLevel: string | null;
  classId: string;
  className: string;
  classNameBn: string | null;
  subjectId: string;
  subjectName: string;
  subjectNameBn: string | null;
  chapterId: string | null;
  chapterTitle: string | null;
  chapterTitleBn: string | null;
  updatedAt: string;
};

export type BoardQuestionsPageResult = {
  items: BoardQuestionItem[];
  nextCursor: string | null;
  total: number;
};

export type BoardPaperSetItem = {
  key: string;
  kind: "board" | "test";
  classId: string;
  classLevel: number;
  className: string;
  classNameBn: string | null;
  subjectId: string;
  subjectName: string;
  subjectNameBn: string | null;
  boardName: string;
  boardYear: number | null;
  sourceName: string | null;
  examLevel: string | null;
  totalQuestions: number;
  mcqCount: number;
  cqCount: number;
};

export type BoardClassOption = {
  id: string;
  name: string;
  nameBn: string | null;
  level: number;
  curriculumClassId: string | null;
};

export type BoardSubjectLink = {
  classId: string;
  subjectId: string;
  subjectName: string;
  subjectNameBn: string | null;
};

export type BoardPapersPageResult = {
  items: BoardPaperSetItem[];
  total: number;
  hasMore: boolean;
};

export type BoardFacetTuple = {
  kind: "board" | "test";
  classId: string;
  subjectId: string;
  boardName: string | null;
  boardYear: number | null;
  type: "MCQ" | "CQ";
};

export type BoardFacetsResult = {
  totalQuestions: number;
  totalPapers: number;
  boards: string[];
  years: number[];
  classes: BoardClassOption[];
  classSubjects: BoardSubjectLink[];
  tuples: BoardFacetTuple[];
};

const boardQuestionSelect = {
  id: true,
  type: true,
  language: true,
  marks: true,
  payload: true,
  source: true,
  questionTypeKey: true,
  sourceType: true,
  boardName: true,
  boardYear: true,
  examLevel: true,
  classId: true,
  subjectId: true,
  chapterId: true,
  updatedAt: true,
  class: { select: { name: true, nameBn: true } },
  subject: { select: { name: true, nameBn: true } },
  chapter: { select: { title: true, titleBn: true } },
} satisfies Prisma.QuestionSelect;

type BoardRow = Prisma.QuestionGetPayload<{ select: typeof boardQuestionSelect }>;

function toBoardItem(row: BoardRow): BoardQuestionItem | null {
  const payload = parseQuestionPayload(row.payload);
  if (!payload) return null;
  return {
    id: row.id,
    type: row.type,
    language: row.language,
    marks: row.marks,
    payload,
    source: row.source,
    questionTypeKey: row.questionTypeKey,
    sourceType: row.sourceType,
    boardName: row.boardName,
    boardYear: row.boardYear,
    examLevel: row.examLevel,
    classId: row.classId,
    className: row.class.name,
    classNameBn: row.class.nameBn,
    subjectId: row.subjectId,
    subjectName: row.subject.name,
    subjectNameBn: row.subject.nameBn,
    chapterId: row.chapterId,
    chapterTitle: row.chapter?.title ?? null,
    chapterTitleBn: row.chapter?.titleBn ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function parseBoardFilters(
  search: Record<string, string | string[] | undefined>,
): BoardQuestionFilters {
  const pick = (key: string) => {
    const value = search[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const typeRaw = pick("type").toUpperCase();
  const type: "" | "MCQ" | "CQ" =
    typeRaw === "MCQ" || typeRaw === "CQ" ? typeRaw : "";
  const scopeRaw = pick("sourceScope");
  const sourceScope: BoardSourceScope =
    scopeRaw === "board" || scopeRaw === "test" ? scopeRaw : "all";
  return {
    classId: pick("classId"),
    subjectId: pick("subjectId"),
    chapterId: pick("chapterId"),
    boardName: pick("boardName").slice(0, 60),
    boardYear: pick("boardYear").slice(0, 10),
    type,
    sourceScope,
    q: pick("q").slice(0, 120),
  };
}

async function resolveAllowedClassIds(
  enabledClassLevels: number[] | null | undefined,
): Promise<{
  classes: BoardClassOption[];
  allowedDbClassIds: string[];
}> {
  const rawClasses = await db.class.findMany({
    where: { isActive: true },
    orderBy: { level: "asc" },
    select: {
      id: true,
      name: true,
      nameBn: true,
      level: true,
      curriculumClassId: true,
    },
  });
  const classes = filterClassesByEnabledLevels(rawClasses, enabledClassLevels);
  const allowedDbIds = new Set<string>();
  for (const c of classes) {
    allowedDbIds.add(c.id);
    if (c.curriculumClassId) allowedDbIds.add(c.curriculumClassId);
  }
  return { classes, allowedDbClassIds: Array.from(allowedDbIds) };
}

async function buildBoardWhere(
  filters: BoardQuestionFilters,
  allowedDbClassIds: string[],
): Promise<Prisma.QuestionWhereInput> {
  let classFilter: Prisma.StringFilter<"Question"> | string | undefined;
  if (filters.classId) {
    const group = await curriculumClassIds(filters.classId);
    const permitted = group.filter((id) => allowedDbClassIds.includes(id));
    classFilter =
      permitted.length > 0 ? { in: permitted } : { in: ["__none__"] };
  } else if (allowedDbClassIds.length > 0) {
    classFilter = { in: allowedDbClassIds };
  } else {
    classFilter = { in: ["__none__"] };
  }

  const parsedYear = parseBoardYearParam(filters.boardYear);
  const scopeWhere: Prisma.QuestionWhereInput =
    filters.sourceScope === "board"
      ? { isBoardQuestion: true }
      : filters.sourceScope === "test"
        ? { isBoardQuestion: false, examLevel: { not: null } }
        : { OR: [{ isBoardQuestion: true }, { examLevel: { not: null } }] };

  return {
    institutionId: null,
    status: "PUBLISHED",
    deletedAt: null,
    unlisted: false,
    ...scopeWhere,
    classId: classFilter,
    ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
    ...(filters.chapterId ? { chapterId: filters.chapterId } : {}),
    ...(filters.boardName
      ? filters.sourceScope === "test"
        ? { source: filters.boardName }
        : { boardName: filters.boardName }
      : {}),
    ...(parsedYear
      ? filters.sourceScope === "test"
        ? { source: { contains: String(parsedYear) } }
        : { boardYear: parsedYear }
      : {}),
    ...(filters.type ? { type: filters.type } : { type: { in: ["MCQ", "CQ"] } }),
    ...(filters.q
      ? { searchText: { contains: filters.q, mode: "insensitive" } }
      : {}),
  };
}

export async function getBoardFacets(
  enabledClassLevels: number[] | null | undefined,
): Promise<BoardFacetsResult> {
  const { classes, allowedDbClassIds } =
    await resolveAllowedClassIds(enabledClassLevels);

  if (allowedDbClassIds.length === 0) {
    return {
      totalQuestions: 0,
      totalPapers: 0,
      boards: [],
      years: [],
      classes: [],
      classSubjects: [],
      tuples: [],
    };
  }

  const baseWhere: Prisma.QuestionWhereInput = {
    institutionId: null,
    status: "PUBLISHED",
    deletedAt: null,
    unlisted: false,
    OR: [{ isBoardQuestion: true }, { examLevel: { not: null } }],
    classId: { in: allowedDbClassIds },
    type: { in: ["MCQ", "CQ"] },
  };

  const [
    totalQuestions,
    boardGroups,
    yearGroups,
    boardPaperGroups,
    testPaperGroups,
    subjectGroups,
    tupleGroups,
  ] = await Promise.all([
    db.question.count({ where: baseWhere }),
    db.question.groupBy({
      by: ["boardName"],
      where: {
        institutionId: null,
        status: "PUBLISHED",
        deletedAt: null,
        unlisted: false,
        isBoardQuestion: true,
        classId: { in: allowedDbClassIds },
        boardName: { not: null },
      },
    }),
    db.question.groupBy({
      by: ["boardYear"],
      where: {
        institutionId: null,
        status: "PUBLISHED",
        deletedAt: null,
        unlisted: false,
        isBoardQuestion: true,
        classId: { in: allowedDbClassIds },
        boardYear: { not: null },
      },
    }),
    db.question.groupBy({
      by: ["classId", "subjectId", "boardName", "boardYear"],
      where: {
        institutionId: null,
        status: "PUBLISHED",
        deletedAt: null,
        unlisted: false,
        isBoardQuestion: true,
        classId: { in: allowedDbClassIds },
        boardName: { not: null },
        boardYear: { not: null },
      },
    }),
    db.question.groupBy({
      by: ["classId", "subjectId", "source"],
      where: {
        institutionId: null,
        status: "PUBLISHED",
        deletedAt: null,
        unlisted: false,
        isBoardQuestion: false,
        examLevel: { not: null },
        classId: { in: allowedDbClassIds },
        source: { not: null },
      },
    }),
    db.question.groupBy({
      by: ["classId", "subjectId"],
      where: baseWhere,
    }),
    db.question.groupBy({
      by: ["isBoardQuestion", "classId", "subjectId", "boardName", "boardYear", "source", "type"],
      where: baseWhere,
    }),
  ]);

  const activeDbClassIds = new Set(subjectGroups.map((g) => g.classId));
  const activeSubjectIds = Array.from(
    new Set(subjectGroups.map((g) => g.subjectId)),
  );
  const subjects =
    activeSubjectIds.length > 0
      ? await db.subject.findMany({
          where: { id: { in: activeSubjectIds } },
          orderBy: { name: "asc" },
          select: { id: true, name: true, nameBn: true },
        })
      : [];
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  // Keep only classes that have board questions (either directly or via curriculum owner)
  const boardClasses = classes.filter(
    (c) =>
      activeDbClassIds.has(c.id) ||
      (c.curriculumClassId ? activeDbClassIds.has(c.curriculumClassId) : false),
  );

  // Map each visible class (including shared-curriculum aliases like Class 10 -> 9, Class 12 -> 11)
  // to the subjects that actually have board questions
  const classSubjects: BoardSubjectLink[] = [];
  const seenLink = new Set<string>();
  for (const cls of boardClasses) {
    const ownerId = cls.curriculumClassId ?? cls.id;
    for (const g of subjectGroups) {
      if (g.classId !== cls.id && g.classId !== ownerId) continue;
      const sub = subjectMap.get(g.subjectId);
      if (!sub) continue;
      const key = `${cls.id}|${sub.id}`;
      if (seenLink.has(key)) continue;
      seenLink.add(key);
      classSubjects.push({
        classId: cls.id,
        subjectId: sub.id,
        subjectName: sub.name,
        subjectNameBn: sub.nameBn,
      });
    }
  }
  classSubjects.sort((a, b) => a.subjectName.localeCompare(b.subjectName));

  const boards = boardGroups
    .map((g) => g.boardName)
    .filter((v): v is string => Boolean(v))
    .sort((a, b) => a.localeCompare(b));
  const years = yearGroups
    .map((g) => g.boardYear)
    .filter((v): v is number => typeof v === "number")
    .sort((a, b) => b - a);

  const tupleSeen = new Set<string>();
  const tuples: BoardFacetTuple[] = [];
  for (const g of tupleGroups) {
    if (g.type !== "MCQ" && g.type !== "CQ") continue;
    const kind: "board" | "test" = g.isBoardQuestion ? "board" : "test";
    const bName = g.isBoardQuestion ? g.boardName : g.source;
    let bYear = g.boardYear;
    if (!g.isBoardQuestion && !bYear && g.source) {
      const m = g.source.match(/\b(20\d{2})\b/);
      if (m) bYear = Number.parseInt(m[1], 10);
    }
    const key = `${kind}|${g.classId}|${g.subjectId}|${bName ?? ""}|${bYear ?? ""}|${g.type}`;
    if (tupleSeen.has(key)) continue;
    tupleSeen.add(key);
    tuples.push({
      kind,
      classId: g.classId,
      subjectId: g.subjectId,
      boardName: bName ?? null,
      boardYear: bYear ?? null,
      type: g.type,
    });
  }

  return {
    totalQuestions,
    totalPapers: boardPaperGroups.length + testPaperGroups.length,
    boards,
    years: Array.from(new Set([...years, 2024])).sort((a, b) => b - a),
    classes: boardClasses,
    classSubjects,
    tuples,
  };
}

export async function listBoardQuestions(input: {
  enabledClassLevels: number[] | null | undefined;
  filters: BoardQuestionFilters;
  cursor?: string | null;
  limit?: number;
}): Promise<BoardQuestionsPageResult> {
  const { allowedDbClassIds } = await resolveAllowedClassIds(
    input.enabledClassLevels,
  );
  const where = await buildBoardWhere(input.filters, allowedDbClassIds);
  const limit = Math.min(Math.max(input.limit ?? BOARD_PAGE_SIZE, 1), 40);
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
      select: boardQuestionSelect,
    }),
    db.question.count({ where }),
  ]);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page
      .map(toBoardItem)
      .filter((item): item is BoardQuestionItem => Boolean(item)),
    nextCursor:
      hasMore && last ? encodeQuestionCursor(last.updatedAt, last.id) : null,
    total,
  };
}

export async function listBoardPaperSets(input: {
  enabledClassLevels: number[] | null | undefined;
  filters: BoardQuestionFilters;
  offset?: number;
  limit?: number;
}): Promise<BoardPapersPageResult> {
  const { allowedDbClassIds } = await resolveAllowedClassIds(
    input.enabledClassLevels,
  );
  const where = await buildBoardWhere(
    { ...input.filters, sourceScope: "board" },
    allowedDbClassIds,
  );

  const parsedYear = parseBoardYearParam(input.filters.boardYear);
  const groups = await db.question.groupBy({
    by: ["classId", "subjectId", "boardName", "boardYear", "examLevel", "type"],
    where: {
      ...where,
      boardName: input.filters.boardName ? input.filters.boardName : { not: null },
      boardYear: parsedYear ?? { not: null },
    },
    _count: { _all: true },
  });

  if (groups.length === 0) return { items: [], total: 0, hasMore: false };

  const classIds = Array.from(new Set(groups.map((g) => g.classId)));
  const subjectIds = Array.from(new Set(groups.map((g) => g.subjectId)));

  const [classes, subjects] = await Promise.all([
    db.class.findMany({
      where: { id: { in: classIds } },
      select: { id: true, level: true, name: true, nameBn: true },
    }),
    db.subject.findMany({
      where: { id: { in: subjectIds } },
      select: { id: true, name: true, nameBn: true },
    }),
  ]);

  const classMap = new Map(classes.map((c) => [c.id, c]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const merged = new Map<string, BoardPaperSetItem>();
  for (const g of groups) {
    if (!g.boardName || !g.boardYear) continue;
    const cls = classMap.get(g.classId);
    const sub = subjectMap.get(g.subjectId);
    if (!cls || !sub) continue;

    const key = `board|${g.classId}|${g.subjectId}|${g.boardName}|${g.boardYear}`;
    let item = merged.get(key);
    if (!item) {
      item = {
        key,
        kind: "board",
        classId: cls.id,
        classLevel: cls.level,
        className: cls.name,
        classNameBn: cls.nameBn,
        subjectId: sub.id,
        subjectName: sub.name,
        subjectNameBn: sub.nameBn,
        boardName: g.boardName,
        boardYear: g.boardYear,
        sourceName: null,
        examLevel: g.examLevel,
        totalQuestions: 0,
        mcqCount: 0,
        cqCount: 0,
      };
      merged.set(key, item);
    }
    const count = g._count._all;
    item.totalQuestions += count;
    if (g.type === "MCQ") item.mcqCount += count;
    else if (g.type === "CQ") item.cqCount += count;
  }

  const all = Array.from(merged.values()).sort((a, b) => {
    if ((b.boardYear ?? 0) !== (a.boardYear ?? 0)) return (b.boardYear ?? 0) - (a.boardYear ?? 0);
    if (a.classLevel !== b.classLevel) return a.classLevel - b.classLevel;
    const s = a.subjectName.localeCompare(b.subjectName);
    if (s !== 0) return s;
    return a.boardName.localeCompare(b.boardName);
  });
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.min(Math.max(input.limit ?? PAPER_PAGE_SIZE, 1), 60);
  const items = all.slice(offset, offset + limit);
  return {
    items,
    total: all.length,
    hasMore: offset + items.length < all.length,
  };
}

export async function listTestPaperSets(input: {
  enabledClassLevels: number[] | null | undefined;
  filters: BoardQuestionFilters;
  offset?: number;
  limit?: number;
}): Promise<BoardPapersPageResult> {
  const { allowedDbClassIds } = await resolveAllowedClassIds(
    input.enabledClassLevels,
  );
  const where = await buildBoardWhere(
    { ...input.filters, sourceScope: "test" },
    allowedDbClassIds,
  );

  const groups = await db.question.groupBy({
    by: ["classId", "subjectId", "source", "examLevel", "type"],
    where: {
      ...where,
      source: input.filters.boardName ? input.filters.boardName : { not: null },
    },
    _count: { _all: true },
  });

  if (groups.length === 0) return { items: [], total: 0, hasMore: false };

  const classIds = Array.from(new Set(groups.map((g) => g.classId)));
  const subjectIds = Array.from(new Set(groups.map((g) => g.subjectId)));

  const [classes, subjects] = await Promise.all([
    db.class.findMany({
      where: { id: { in: classIds } },
      select: { id: true, level: true, name: true, nameBn: true },
    }),
    db.subject.findMany({
      where: { id: { in: subjectIds } },
      select: { id: true, name: true, nameBn: true },
    }),
  ]);

  const classMap = new Map(classes.map((c) => [c.id, c]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const merged = new Map<string, BoardPaperSetItem>();
  for (const g of groups) {
    if (!g.source) continue;
    const cls = classMap.get(g.classId);
    const sub = subjectMap.get(g.subjectId);
    if (!cls || !sub) continue;

    const yearMatch = g.source.match(/\b(20\d{2})\b/);
    const parsedYear = yearMatch ? Number.parseInt(yearMatch[1], 10) : null;
    const key = `test|${g.classId}|${g.subjectId}|${g.source}`;
    let item = merged.get(key);
    if (!item) {
      item = {
        key,
        kind: "test",
        classId: cls.id,
        classLevel: cls.level,
        className: cls.name,
        classNameBn: cls.nameBn,
        subjectId: sub.id,
        subjectName: sub.name,
        subjectNameBn: sub.nameBn,
        boardName: g.source,
        boardYear: parsedYear,
        sourceName: g.source,
        examLevel: g.examLevel,
        totalQuestions: 0,
        mcqCount: 0,
        cqCount: 0,
      };
      merged.set(key, item);
    }
    const count = g._count._all;
    item.totalQuestions += count;
    if (g.type === "MCQ") item.mcqCount += count;
    else if (g.type === "CQ") item.cqCount += count;
  }

  const all = Array.from(merged.values()).sort((a, b) => {
    if ((b.boardYear ?? 0) !== (a.boardYear ?? 0)) return (b.boardYear ?? 0) - (a.boardYear ?? 0);
    if (a.classLevel !== b.classLevel) return a.classLevel - b.classLevel;
    const s = a.subjectName.localeCompare(b.subjectName);
    if (s !== 0) return s;
    return a.boardName.localeCompare(b.boardName);
  });
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.min(Math.max(input.limit ?? PAPER_PAGE_SIZE, 1), 60);
  const items = all.slice(offset, offset + limit);
  return {
    items,
    total: all.length,
    hasMore: offset + items.length < all.length,
  };
}
