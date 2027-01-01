import type { Prisma, QuestionStatus, QuestionType } from "@prisma/client";
import { parseBoardYearParam } from "@/lib/board-questions";
import { db } from "@/lib/db";
import { parseQuestionTypeFilter } from "@/lib/question-type-filter";
import { curriculumClassIds } from "@/lib/taxonomy-alias";

const TYPE_VALUES: QuestionType[] = ["MCQ", "CQ"];
const STATUS_VALUES: QuestionStatus[] = ["DRAFT", "PUBLISHED", "ARCHIVED"];

export type GlobalQuestionFilters = {
  q: string;
  type?: QuestionType;
  status?: QuestionStatus;
  classId: string;
  subjectId: string;
  chapterId: string;
  questionTypeKey: string;
  sourceType: string;
  boardScope: "" | "board" | "regular";
  boardName: string;
  boardYear: string;
};

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export function readGlobalQuestionFilters(
  params: Record<string, string | string[] | undefined>,
): GlobalQuestionFilters {
  const typeParam = first(params.type) as QuestionType;
  const statusParam = first(params.status) as QuestionStatus;
  const questionType = first(params.questionType);
  const pickedType = questionType
    ? parseQuestionTypeFilter(questionType)
    : { questionTypeKey: "", sourceType: first(params.sourceType).slice(0, 80) };
  const rawBoardScope = first(params.boardScope);
  const boardScope: "" | "board" | "regular" =
    rawBoardScope === "board" || rawBoardScope === "regular"
      ? rawBoardScope
      : "";
  return {
    q: first(params.q),
    type: TYPE_VALUES.includes(typeParam) ? typeParam : undefined,
    status: STATUS_VALUES.includes(statusParam) ? statusParam : undefined,
    classId: first(params.classId),
    subjectId: first(params.subjectId),
    chapterId: first(params.chapterId),
    questionTypeKey: pickedType.questionTypeKey,
    sourceType: pickedType.sourceType,
    boardScope,
    boardName: first(params.boardName).slice(0, 60),
    boardYear: first(params.boardYear).slice(0, 10),
  };
}

/**
 * A chapter filter only counts when the chapter belongs to the chosen class and
 * subject, so a stale link from another subject cannot hide every row.
 */
export async function buildGlobalQuestionWhere(
  filters: GlobalQuestionFilters,
): Promise<Prisma.QuestionWhereInput> {
  const classGroup = filters.classId
    ? await curriculumClassIds(filters.classId)
    : [];

  let chapterId = "";
  if (filters.chapterId) {
    const link = {
      ...(classGroup.length > 0 ? { classId: { in: classGroup } } : {}),
      ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
    };
    const chapter = await db.chapter.findFirst({
      where: {
        id: filters.chapterId,
        ...(Object.keys(link).length > 0 ? { classSubject: link } : {}),
      },
      select: { id: true },
    });
    if (chapter) chapterId = chapter.id;
  }

  const parsedBoardYear = parseBoardYearParam(filters.boardYear);

  return {
    institutionId: null,
    deletedAt: null,
    // Primary sections are GROUP rows; they live in the Primary tab, not the bank.
    type: filters.type ?? { in: TYPE_VALUES },
    ...(filters.status ? { status: filters.status } : {}),
    ...(classGroup.length > 0 ? { classId: { in: classGroup } } : {}),
    ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
    ...(chapterId ? { chapterId } : {}),
    ...(filters.questionTypeKey
      ? { questionTypeKey: filters.questionTypeKey }
      : {}),
    ...(filters.sourceType ? { sourceType: filters.sourceType } : {}),
    ...(filters.boardScope === "board"
      ? {
          isBoardQuestion: true,
          ...(filters.boardName ? { boardName: filters.boardName } : {}),
          ...(parsedBoardYear ? { boardYear: parsedBoardYear } : {}),
        }
      : filters.boardScope === "regular"
        ? { isBoardQuestion: false }
        : {}),
    ...(filters.q
      ? { searchText: { contains: filters.q, mode: "insensitive" as const } }
      : {}),
  };
}
