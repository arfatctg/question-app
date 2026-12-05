import type { PaperStatus, Prisma } from "@prisma/client";

export const PAPER_STATUS_VALUES = [
  "DRAFT",
  "IN_PROGRESS",
  "COMPLETE",
  "FINALIZED",
] as const satisfies readonly PaperStatus[];

export type PaperListFilters = {
  status: PaperStatus | "all";
  classId: string;
  examId: string;
  year: string;
  q: string;
};

export const emptyPaperListFilters: PaperListFilters = {
  status: "all",
  classId: "",
  examId: "",
  year: "",
  q: "",
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export function parsePaperListFilters(
  input: Record<string, string | string[] | undefined>,
): PaperListFilters {
  const status = firstValue(input.status);
  const year = firstValue(input.year);
  const classId = firstValue(input.classId);
  const examId = firstValue(input.examId);
  return {
    status: (PAPER_STATUS_VALUES as readonly string[]).includes(status)
      ? (status as PaperStatus)
      : "all",
    classId: classId === "all" ? "" : classId.slice(0, 40),
    examId: examId === "all" ? "" : examId.slice(0, 40),
    year: /^\d{4}$/.test(year) ? year : "",
    q: firstValue(input.q).trim().slice(0, 120),
  };
}

export function hasPaperListFilters(filters: PaperListFilters) {
  return Boolean(
    filters.status !== "all" ||
      filters.classId ||
      filters.examId ||
      filters.year ||
      filters.q,
  );
}

export function paperListWhere(
  institutionId: string,
  filters: PaperListFilters,
): Prisma.PaperWhereInput {
  const where: Prisma.PaperWhereInput = {
    institutionId,
    deletedAt: null,
  };

  // Deleting an exam is a soft delete that leaves its papers in place, so hide
  // papers whose exam is gone while keeping papers that never had one.
  const conditions: Prisma.PaperWhereInput[] = [
    { OR: [{ examId: null }, { exam: { deletedAt: null } }] },
  ];

  if (filters.status !== "all") conditions.push({ status: filters.status });
  if (filters.classId) conditions.push({ classId: filters.classId });
  if (filters.examId) {
    conditions.push(
      filters.examId === "none" ? { examId: null } : { examId: filters.examId },
    );
  }
  if (filters.q) {
    conditions.push({ title: { contains: filters.q, mode: "insensitive" } });
  }

  if (filters.year) {
    const year = Number(filters.year);
    conditions.push({
      OR: [
        { exam: { academicYear: filters.year } },
        {
          examId: null,
          createdAt: {
            gte: new Date(Date.UTC(year, 0, 1)),
            lt: new Date(Date.UTC(year + 1, 0, 1)),
          },
        },
      ],
    });
  }

  where.AND = conditions;
  return where;
}
