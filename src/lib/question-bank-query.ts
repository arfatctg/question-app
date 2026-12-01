import type { Prisma, QuestionStatus, QuestionType } from "@prisma/client";
import { db } from "@/lib/db";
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
  sourceType: string;
};

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export function readGlobalQuestionFilters(
  params: Record<string, string | string[] | undefined>,
): GlobalQuestionFilters {
  const typeParam = first(params.type) as QuestionType;
  const statusParam = first(params.status) as QuestionStatus;
  return {
    q: first(params.q),
    type: TYPE_VALUES.includes(typeParam) ? typeParam : undefined,
    status: STATUS_VALUES.includes(statusParam) ? statusParam : undefined,
    classId: first(params.classId),
    subjectId: first(params.subjectId),
    chapterId: first(params.chapterId),
    sourceType: first(params.sourceType).slice(0, 80),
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

  return {
    institutionId: null,
    deletedAt: null,
    // Primary sections are GROUP rows; they live in the Primary tab, not the bank.
    type: filters.type ?? { in: TYPE_VALUES },
    ...(filters.status ? { status: filters.status } : {}),
    ...(classGroup.length > 0 ? { classId: { in: classGroup } } : {}),
    ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
    ...(chapterId ? { chapterId } : {}),
    ...(filters.sourceType ? { sourceType: filters.sourceType } : {}),
    ...(filters.q
      ? { searchText: { contains: filters.q, mode: "insensitive" as const } }
      : {}),
  };
}
