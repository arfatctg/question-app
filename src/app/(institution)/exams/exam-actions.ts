"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import {
  canAccessExam,
  resolveExamScope,
  type ExamViewer,
} from "@/lib/exam-access";
import { SLOT_DEFAULTS } from "@/lib/exam-status";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import { requireWriteAccess } from "@/lib/subscription-access";
import { assertTenantOwned } from "@/lib/tenant-scope";
import { can, requireTenant } from "@/lib/tenant";

const examStatusOverride = z.enum(["AUTO", "SCHEDULED", "RUNNING", "COMPLETED"]);

const examSchema = z.object({
  name: z.string().trim().min(2, "Enter an exam name.").max(140),
  description: z.string().trim().max(400).optional(),
  examTypeId: z.string().trim().optional(),
  academicYear: z.string().trim().max(20).optional(),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  statusMode: examStatusOverride,
  paperTypes: z.array(z.enum(["MCQ", "CQ"])).min(1, "Choose at least one paper type."),
  cells: z.string().min(1, "Select at least one class and subject."),
});

const cellSchema = z.array(
  z.object({
    classId: z.string().min(1),
    subjectId: z.string().min(1),
  }),
);

const slotTargetSchema = z.object({
  targetCount: z.coerce
    .number()
    .int("Question count must be a whole number.")
    .min(1, "At least one question.")
    .max(200),
  targetMarks: z.coerce
    .number()
    .min(1, "Total marks must be positive.")
    .max(1000),
});

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Please check the values and try again.";
}

function parseDate(value: string) {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function viewerOf(tenant: Awaited<ReturnType<typeof requireTenant>>): ExamViewer {
  return {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
}

async function lapsedPlan(institutionId: string) {
  const write = await requireWriteAccess(institutionId);
  return write.ok ? null : write.error;
}

function refreshExam(id?: string) {
  revalidatePath("/exams");
  revalidatePath("/home");
  if (id) revalidatePath(`/exams/${id}`);
}

async function validateCells(cells: { classId: string; subjectId: string }[]) {
  const classIds = [...new Set(cells.map((cell) => cell.classId))];
  const subjectIds = [...new Set(cells.map((cell) => cell.subjectId))];

  const [classes, subjects, pairs] = await Promise.all([
    db.class.findMany({
      where: { id: { in: classIds }, isActive: true },
      select: { id: true },
    }),
    db.subject.findMany({
      where: { id: { in: subjectIds }, isActive: true },
      select: { id: true },
    }),
    db.classSubject.findMany({
      where: {
        classId: { in: classIds },
        subjectId: { in: subjectIds },
        isActive: true,
      },
      select: { classId: true, subjectId: true },
    }),
  ]);

  const pairKeys = new Set(pairs.map((pair) => `${pair.classId}:${pair.subjectId}`));
  const validClassIds = new Set(classes.map((item) => item.id));
  const validSubjectIds = new Set(subjects.map((item) => item.id));

  const allValid = cells.every(
    (cell) =>
      validClassIds.has(cell.classId) &&
      validSubjectIds.has(cell.subjectId) &&
      pairKeys.has(`${cell.classId}:${cell.subjectId}`),
  );

  return allValid;
}

export async function createExam(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.examCreate)) {
    return { error: "You do not have permission to create exams." };
  }
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };

  const parsed = examSchema.safeParse({
    name: text(formData, "name"),
    description: text(formData, "description"),
    examTypeId: text(formData, "examTypeId"),
    academicYear: text(formData, "academicYear"),
    startDate: text(formData, "startDate"),
    endDate: text(formData, "endDate"),
    statusMode: text(formData, "statusMode") || "AUTO",
    paperTypes: formData.getAll("paperTypes").filter((value): value is string => typeof value === "string"),
    cells: text(formData, "cells"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  let cells: z.infer<typeof cellSchema>;
  try {
    cells = cellSchema.parse(JSON.parse(parsed.data.cells));
  } catch {
    return { error: "Choose at least one class and subject." };
  }

  const startDate = parseDate(parsed.data.startDate ?? "");
  const endDate = parseDate(parsed.data.endDate ?? "");
  if (startDate === undefined || endDate === undefined) {
    return { error: "Enter valid dates." };
  }
  if (startDate && endDate && endDate < startDate) {
    return { error: "The end date must be on or after the start date." };
  }

  const valid = await validateCells(cells);
  if (!valid) {
    return { error: "One of the selected class and subject combinations is not offered." };
  }

  const uniqueCells = [
    ...new Map(cells.map((cell) => [`${cell.classId}:${cell.subjectId}`, cell])).values(),
  ];
  const paperTypes = parsed.data.paperTypes as ("MCQ" | "CQ")[];

  const exam = await db.exam.create({
    data: {
      institutionId: tenant.institution.id,
      name: parsed.data.name,
      description: parsed.data.description || null,
      examTypeId: parsed.data.examTypeId || null,
      academicYear: parsed.data.academicYear || null,
      startDate,
      endDate,
      status: parsed.data.statusMode === "AUTO" ? "SCHEDULED" : parsed.data.statusMode,
      statusOverride: parsed.data.statusMode !== "AUTO",
      createdById: tenant.user.id,
      slots: {
        create: uniqueCells.flatMap((cell) =>
          paperTypes.map((paperType) => ({
            classId: cell.classId,
            subjectId: cell.subjectId,
            paperType,
            targetCount: SLOT_DEFAULTS[paperType].targetCount,
            targetMarks: SLOT_DEFAULTS[paperType].targetMarks,
          })),
        ),
      },
    },
  });

  await recordAudit({
    action: "exam.created",
    entityType: "Exam",
    entityId: exam.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      name: exam.name,
      slots: uniqueCells.length * paperTypes.length,
      paperTypes,
    },
  });

  refreshExam(exam.id);
  return { success: "Exam created." };
}

export async function updateExam(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };
  const viewer = viewerOf(tenant);
  const updateScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examUpdate,
  );

  const examId = text(formData, "examId");
  const exam = examId
    ? await db.exam.findFirst({
        where: { id: examId, institutionId: tenant.institution.id, deletedAt: null },
      })
    : null;
  if (!exam) return { error: "Exam not found." };
  if (!canAccessExam(viewer, updateScope, exam)) {
    return { error: "You cannot edit this exam." };
  }

  const parsed = examSchema.safeParse({
    name: text(formData, "name"),
    description: text(formData, "description"),
    examTypeId: text(formData, "examTypeId"),
    academicYear: text(formData, "academicYear"),
    startDate: text(formData, "startDate"),
    endDate: text(formData, "endDate"),
    statusMode: text(formData, "statusMode") || "AUTO",
    paperTypes: formData.getAll("paperTypes").filter((value): value is string => typeof value === "string"),
    cells: text(formData, "cells"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  let cells: z.infer<typeof cellSchema>;
  try {
    cells = cellSchema.parse(JSON.parse(parsed.data.cells));
  } catch {
    return { error: "Choose at least one class and subject." };
  }

  const startDate = parseDate(parsed.data.startDate ?? "");
  const endDate = parseDate(parsed.data.endDate ?? "");
  if (startDate === undefined || endDate === undefined) {
    return { error: "Enter valid dates." };
  }
  if (startDate && endDate && endDate < startDate) {
    return { error: "The end date must be on or after the start date." };
  }

  const valid = await validateCells(cells);
  if (!valid) {
    return { error: "One of the selected class and subject combinations is not offered." };
  }

  const uniqueCells = [
    ...new Map(cells.map((cell) => [`${cell.classId}:${cell.subjectId}`, cell])).values(),
  ];
  const paperTypes = parsed.data.paperTypes as ("MCQ" | "CQ")[];

  const desired = new Map(
    uniqueCells.flatMap((cell) =>
      paperTypes.map((paperType) => [
        `${cell.classId}:${cell.subjectId}:${paperType}`,
        { ...cell, paperType },
      ] as const),
    ),
  );

  const existing = await db.examSlot.findMany({
    where: { examId: exam.id },
    select: { id: true, classId: true, subjectId: true, paperType: true, _count: { select: { papers: true } } },
  });

  const existingKeys = new Set(
    existing.map((slot) => `${slot.classId}:${slot.subjectId}:${slot.paperType}`),
  );

  const toCreate = [...desired.entries()]
    .filter(([key]) => !existingKeys.has(key))
    .map(([, cell]) => ({
      examId: exam.id,
      classId: cell.classId,
      subjectId: cell.subjectId,
      paperType: cell.paperType,
      targetCount: SLOT_DEFAULTS[cell.paperType].targetCount,
      targetMarks: SLOT_DEFAULTS[cell.paperType].targetMarks,
    }));

  const removedSlots = existing.filter(
    (slot) => !desired.has(`${slot.classId}:${slot.subjectId}:${slot.paperType}`),
  );
  if (removedSlots.some((slot) => slot._count.papers > 0)) {
    return {
      error: "A paper already exists for a slot you removed. Delete or finish those papers first.",
    };
  }

  await db.$transaction([
    db.exam.update({
      where: { id: exam.id },
      data: {
        name: parsed.data.name,
        description: parsed.data.description || null,
        examTypeId: parsed.data.examTypeId || null,
        academicYear: parsed.data.academicYear || null,
        startDate,
        endDate,
        status: parsed.data.statusMode === "AUTO" ? "SCHEDULED" : parsed.data.statusMode,
        statusOverride: parsed.data.statusMode !== "AUTO",
      },
    }),
    ...(toCreate.length ? [db.examSlot.createMany({ data: toCreate })] : []),
    ...(removedSlots.length
      ? [db.examSlot.deleteMany({ where: { id: { in: removedSlots.map((slot) => slot.id) } } })]
      : []),
  ]);

  await recordAudit({
    action: "exam.updated",
    entityType: "Exam",
    entityId: exam.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { name: parsed.data.name, addedSlots: toCreate.length, removedSlots: removedSlots.length },
  });

  refreshExam(exam.id);
  return { success: "Exam updated." };
}

export async function deleteExam(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };
  const viewer = viewerOf(tenant);
  const deleteScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examDelete,
  );

  const examId = text(formData, "examId");
  const exam = examId
    ? await db.exam.findFirst({
        where: { id: examId, institutionId: tenant.institution.id, deletedAt: null },
      })
    : null;
  if (!exam) return { error: "Exam not found." };
  if (!canAccessExam(viewer, deleteScope, exam)) {
    return { error: "You cannot delete this exam." };
  }

  await db.exam.update({
    where: { id: exam.id },
    data: { deletedAt: new Date() },
  });

  await recordAudit({
    action: "exam.deleted",
    entityType: "Exam",
    entityId: exam.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { name: exam.name },
  });

  refreshExam(exam.id);
  return { success: "Exam deleted." };
}

export async function assignExam(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };
  const viewer = viewerOf(tenant);
  const updateScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examUpdate,
  );

  const examId = text(formData, "examId");
  const assigneeId = text(formData, "assigneeId") || null;

  const exam = examId
    ? await db.exam.findFirst({
        where: { id: examId, institutionId: tenant.institution.id, deletedAt: null },
      })
    : null;
  if (!exam) return { error: "Exam not found." };
  if (!canAccessExam(viewer, updateScope, exam)) {
    return { error: "You cannot assign this exam." };
  }

  if (assigneeId) {
    const membership = await db.membership.findFirst({
      where: { userId: assigneeId, institutionId: tenant.institution.id, status: "ACTIVE" },
      select: { id: true },
    });
    if (!membership) {
      return { error: "Choose an active member of this institution." };
    }
  }

  await db.exam.update({
    where: { id: exam.id },
    data: { assigneeId },
  });

  await recordAudit({
    action: "exam.assigned",
    entityType: "Exam",
    entityId: exam.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { assigneeId },
  });

  refreshExam(exam.id);
  return { success: assigneeId ? "Exam assigned." : "Exam unassigned." };
}

export async function updateSlotTargets(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };
  const viewer = viewerOf(tenant);
  const updateScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examUpdate,
  );

  const slotId = text(formData, "slotId");
  const slot = slotId
    ? await db.examSlot.findFirst({
        where: { id: slotId, exam: { institutionId: tenant.institution.id, deletedAt: null } },
        select: {
          id: true,
          examId: true,
          exam: {
            select: { institutionId: true, createdById: true, assigneeId: true },
          },
        },
      })
    : null;
  if (!slot) return { error: "Slot not found." };
  const exam = assertTenantOwned(
    { ...slot.exam, id: slot.examId },
    tenant.institution.id,
  );
  if (!canAccessExam(viewer, updateScope, exam)) {
    return { error: "You cannot change this slot." };
  }

  const parsed = slotTargetSchema.safeParse({
    targetCount: text(formData, "targetCount"),
    targetMarks: text(formData, "targetMarks"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  await db.examSlot.update({
    where: { id: slot.id },
    data: {
      targetCount: parsed.data.targetCount,
      targetMarks: parsed.data.targetMarks,
    },
  });

  await recordAudit({
    action: "exam.slot_targets_updated",
    entityType: "ExamSlot",
    entityId: slot.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: parsed.data,
  });

  refreshExam(slot.examId);
  return { success: "Blueprint updated." };
}
