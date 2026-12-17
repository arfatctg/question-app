"use server";

import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { resolveTotalObtained } from "@/lib/results";
import { can, requireTenant, type TenantContext } from "@/lib/tenant";

function canManageResults(tenant: TenantContext) {
  return can(tenant, PERMISSIONS.resultManage) || can(tenant, PERMISSIONS.examUpdate);
}

export type SaveMarkRow = {
  enrollmentId: string;
  cqMarks: number | null;
  mcqMarks: number | null;
  practicalMarks: number | null;
  obtainedMarks: number;
  fullMarks: number;
  isOptional: boolean;
  isAbsent: boolean;
  remarks?: string | null;
};

export async function saveExamMarks(input: {
  examId: string;
  slotId?: string | null;
  subjectId: string;
  rows: SaveMarkRow[];
}): Promise<{ ok: true; saved: number } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageResults(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const exam = await db.exam.findFirst({
    where: {
      id: input.examId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: { id: true, resultsLocked: true },
  });
  if (!exam) return { ok: false, error: t("Something went wrong.") };
  if (exam.resultsLocked) {
    return { ok: false, error: t("Results are locked") };
  }

  let saved = 0;
  await db.$transaction(async (tx) => {
    for (const row of input.rows) {
      const fullMarks = Math.max(1, Number(row.fullMarks) || 100);
      const obtained = row.isAbsent
        ? 0
        : Math.max(
            0,
            Math.min(
              fullMarks,
              resolveTotalObtained({
                cqMarks: row.cqMarks,
                mcqMarks: row.mcqMarks,
                practicalMarks: row.practicalMarks,
                obtainedMarks: row.obtainedMarks,
                isAbsent: row.isAbsent,
              }),
            ),
          );

      await tx.examMark.upsert({
        where: {
          examId_enrollmentId_subjectId: {
            examId: exam.id,
            enrollmentId: row.enrollmentId,
            subjectId: input.subjectId,
          },
        },
        update: {
          slotId: input.slotId ?? null,
          cqMarks: row.cqMarks,
          mcqMarks: row.mcqMarks,
          practicalMarks: row.practicalMarks,
          obtainedMarks: obtained,
          fullMarks,
          isOptional: Boolean(row.isOptional),
          isAbsent: Boolean(row.isAbsent),
          remarks: row.remarks?.trim() || null,
          enteredById: tenant.user.id,
        },
        create: {
          institutionId: tenant.institution.id,
          examId: exam.id,
          slotId: input.slotId ?? null,
          enrollmentId: row.enrollmentId,
          subjectId: input.subjectId,
          cqMarks: row.cqMarks,
          mcqMarks: row.mcqMarks,
          practicalMarks: row.practicalMarks,
          obtainedMarks: obtained,
          fullMarks,
          isOptional: Boolean(row.isOptional),
          isAbsent: Boolean(row.isAbsent),
          remarks: row.remarks?.trim() || null,
          enteredById: tenant.user.id,
        },
      });
      saved += 1;
    }
  });

  revalidatePath(`/exams/${exam.id}/marks`);
  revalidatePath(`/exams/${exam.id}/results`);
  return { ok: true, saved };
}

export async function toggleExamResultsLock(input: {
  examId: string;
  locked: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageResults(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const exam = await db.exam.findFirst({
    where: {
      id: input.examId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: { id: true },
  });
  if (!exam) return { ok: false, error: t("Something went wrong.") };

  await db.exam.update({
    where: { id: exam.id },
    data: {
      resultsLocked: input.locked,
      resultsLockedAt: input.locked ? new Date() : null,
    },
  });

  await recordAudit({
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    action: input.locked ? "exam.results_locked" : "exam.results_unlocked",
    entityType: "Exam",
    entityId: exam.id,
  });

  revalidatePath(`/exams/${exam.id}/marks`);
  revalidatePath(`/exams/${exam.id}/results`);
  return { ok: true };
}

export async function saveExamSlotRoutine(input: {
  examId: string;
  entries: { slotId: string; examDate: string; examTime: string }[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageResults(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const exam = await db.exam.findFirst({
    where: {
      id: input.examId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: { id: true },
  });
  if (!exam) return { ok: false, error: t("Something went wrong.") };

  await db.$transaction(
    input.entries.map((entry) =>
      db.examSlot.updateMany({
        where: { id: entry.slotId, examId: exam.id },
        data: {
          examDate: entry.examDate
            ? new Date(`${entry.examDate}T00:00:00.000Z`)
            : null,
          examTime: entry.examTime.trim() || null,
        },
      }),
    ),
  );

  revalidatePath(`/exams/${exam.id}/admit-cards`);
  return { ok: true };
}
