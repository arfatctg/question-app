"use server";

import type { Prisma, QuestionType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getLocale, getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { boardDisplayName } from "@/lib/board-questions";
import { db } from "@/lib/db";
import { buildQuestionSnapshot } from "@/lib/paper-queries";
import { clampItemMarks, MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import { PERMISSIONS } from "@/lib/permissions";
import { isSubjectPairInPlanScope } from "@/lib/plan-pricing";
import { consumePaperCredit, paperCapacity } from "@/lib/quota";
import { getSubscriptionClassScope } from "@/lib/subscription-access";
import { curriculumClassIds } from "@/lib/taxonomy-alias";
import { can, requireTenant } from "@/lib/tenant";

export async function createPaperFromBoardSet(input: {
  classId: string;
  subjectId: string;
  boardName?: string;
  boardYear?: number | null;
  sourceName?: string | null;
  kind?: "board" | "test";
  typeFilter?: "MCQ" | "CQ" | "";
}): Promise<{ ok: true; paperId: string } | { ok: false; error: string }> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tenant = await requireTenant();

  if (!can(tenant, PERMISSIONS.paperCreate)) {
    return {
      ok: false,
      error: t("You do not have permission to create papers."),
    };
  }

  const isTest = input.kind === "test" || Boolean(input.sourceName?.trim());
  const boardName = input.boardName?.trim() ?? "";
  const boardYear = input.boardYear ? Math.trunc(input.boardYear) : 0;
  const sourceName = input.sourceName?.trim() ?? "";

  if (!input.classId || !input.subjectId || (!isTest && (!boardName || !boardYear)) || (isTest && !sourceName)) {
    return { ok: false, error: t("Could not create paper from board set.") };
  }

  const [cls, subject] = await Promise.all([
    db.class.findFirst({
      where: { id: input.classId, isActive: true },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    db.subject.findFirst({
      where: { id: input.subjectId, isActive: true },
      select: { id: true, name: true, nameBn: true },
    }),
  ]);
  if (!cls || !subject) {
    return { ok: false, error: t("Could not create paper from board set.") };
  }

  const planScope = await getSubscriptionClassScope(tenant.institution.id);
  if (!isSubjectPairInPlanScope(planScope, cls, subject.id)) {
    return {
      ok: false,
      error: t("This class or subject is outside your current plan."),
    };
  }

  const capacity = await paperCapacity(tenant.institution.id, 1, {
    classId: cls.id,
    subjectId: subject.id,
  });
  if (!capacity.ok) {
    return { ok: false, error: t.text(capacity.error) };
  }

  const classIds = await curriculumClassIds(cls.id);
  const typeWhere: Prisma.EnumQuestionTypeFilter<"Question"> | QuestionType =
    input.typeFilter === "MCQ" || input.typeFilter === "CQ"
      ? input.typeFilter
      : { in: ["MCQ", "CQ"] };

  const questions = await db.question.findMany({
    where: {
      institutionId: null,
      status: "PUBLISHED",
      deletedAt: null,
      unlisted: false,
      ...(isTest
        ? { isBoardQuestion: false, source: sourceName }
        : { isBoardQuestion: true, boardName, boardYear }),
      classId: { in: classIds },
      subjectId: subject.id,
      type: typeWhere,
    },
    orderBy: [{ type: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: MAX_PAPER_ITEMS,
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

  if (questions.length === 0) {
    return { ok: false, error: t("No board questions match these filters.") };
  }

  const hasCq = questions.some((q) => q.type === "CQ");
  const paperType = hasCq ? "CQ" : "MCQ";

  const itemRows = questions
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
  const bengali = locale === "bn";
  const subjLabel = bengali && subject.nameBn ? subject.nameBn : subject.name;
  const setLabel = isTest
    ? sourceName
    : `${boardDisplayName(boardName, bengali)} ${bengali ? toBengaliDigits(boardYear) : String(boardYear)}`;
  const title = `${subjLabel} — ${setLabel}`.slice(0, 120);

  const paper = await db.paper.create({
    data: {
      institutionId: tenant.institution.id,
      examId: null,
      slotId: null,
      classId: cls.id,
      subjectId: subject.id,
      paperType,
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
      fromBoardSet: true,
      classId: cls.id,
      subjectId: subject.id,
      boardName,
      boardYear,
      paperType,
      itemCount: itemRows.length,
    },
  });

  revalidatePath("/papers");
  return { ok: true, paperId: paper.id };
}
