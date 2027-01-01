"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PrimarySectionShape } from "@prisma/client";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { isSectionShape } from "@/lib/group-kinds";
import { SHAPE_TO_DB } from "@/lib/section-types";
import { requireMasterAccess } from "@/lib/session";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";
import type { ActionState } from "@/lib/form-state";

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

type TargetRef = { classId: string; subjectId: string };

function targets(formData: FormData): TargetRef[] {
  const pairs = new Map<string, TargetRef>();
  for (const value of formData.getAll("targets")) {
    if (typeof value !== "string") continue;
    const [classId, subjectId] = value.split(":");
    if (!classId || !subjectId) continue;
    pairs.set(`${classId}:${subjectId}`, { classId, subjectId });
  }
  return Array.from(pairs.values());
}

const sluga = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Check the values and try again.";
}

const fieldsSchema = z.object({
  label: z.string().min(1, "Enter a section name."),
  labelBn: z.string().min(1, "Enter the Bangla section name."),
  instruction: z.string().min(1, "Enter the instruction students will see."),
  instructionBn: z.string().min(1, "Enter the Bangla instruction."),
  shape: z.string(),
  perItemMarks: z.coerce.number().min(0.5).max(100),
  defaultChoose: z.coerce.number().int().min(1).max(100),
  defaultGroupDisplay: z.enum(["list", "grouped", "inline"]).default("list"),
  order: z.coerce.number().int().min(0).max(9999),
  isActive: z.boolean(),
  targets: z
    .array(
      z.object({
        classId: z.string().min(1),
        subjectId: z.string().min(1),
      }),
    )
    .min(1, "Pick at least one class and subject."),
});

function readFields(formData: FormData) {
  return fieldsSchema.safeParse({
    label: text(formData, "label"),
    labelBn: text(formData, "labelBn"),
    instruction: text(formData, "instruction"),
    instructionBn: text(formData, "instructionBn"),
    shape: text(formData, "shape"),
    perItemMarks: text(formData, "perItemMarks") || 1,
    defaultChoose: text(formData, "defaultChoose") || 1,
    defaultGroupDisplay: text(formData, "defaultGroupDisplay") || "list",
    order: text(formData, "order") || 0,
    isActive: text(formData, "isActive") !== "false",
    targets: targets(formData),
  });
}

/**
 * Every pair must be an active class-subject link. Targets are stored on the
 * class that owns the curriculum, so a class sharing another's curriculum
 * (10 → 9) resolves to its owner and duplicates are dropped.
 */
async function validTargets(pairs: TargetRef[]): Promise<TargetRef[] | null> {
  const owners = new Map<string, string>();
  for (const classId of new Set(pairs.map((pair) => pair.classId))) {
    owners.set(classId, await curriculumOwnerClassId(classId));
  }
  const normalized: TargetRef[] = [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    const classId = owners.get(pair.classId) ?? pair.classId;
    const key = `${classId}:${pair.subjectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({ classId, subjectId: pair.subjectId });
  }

  const classIds = Array.from(new Set(normalized.map((pair) => pair.classId)));
  const subjectIds = Array.from(new Set(normalized.map((pair) => pair.subjectId)));
  const [classrooms, links] = await Promise.all([
    db.class.findMany({
      where: { id: { in: classIds } },
      select: { id: true },
    }),
    db.classSubject.findMany({
      where: {
        classId: { in: classIds },
        subjectId: { in: subjectIds },
        isActive: true,
        subject: { isActive: true },
      },
      select: { classId: true, subjectId: true },
    }),
  ]);
  const knownClasses = new Set(classrooms.map((room) => room.id));
  const knownPairs = new Set(
    links.map((link) => `${link.classId}:${link.subjectId}`),
  );
  const valid = normalized.every(
    (pair) =>
      knownClasses.has(pair.classId) &&
      knownPairs.has(`${pair.classId}:${pair.subjectId}`),
  );
  return valid ? normalized : null;
}

function refresh() {
  revalidatePath("/master", "layout");
}

export async function createSectionType(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMasterAccess(PERMISSIONS.taxonomyManage);

  const parsed = readFields(formData);
  if (!parsed.success) return { error: t.text(firstIssue(parsed.error)) };
  const shapeKey = parsed.data.shape;
  if (!isSectionShape(shapeKey)) {
    return { error: t("Choose how the question type prints.") };
  }

  const key = sluga(text(formData, "key") || parsed.data.label);
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(key)) {
    return { error: t("The key must start with a letter and use only a–z, 0–9 and _.") };
  }
  if (await db.primarySectionType.findUnique({ where: { key }, select: { id: true } })) {
    return { error: t("A section with the key {key} already exists.", { key }) };
  }

  const mapped = await validTargets(parsed.data.targets);
  if (!mapped) {
    return { error: t("Pick a subject that is linked to its class.") };
  }

  const shape = SHAPE_TO_DB[shapeKey] as PrimarySectionShape;
  const created = await db.primarySectionType.create({
    data: {
      key,
      label: parsed.data.label,
      labelBn: parsed.data.labelBn,
      instruction: parsed.data.instruction,
      instructionBn: parsed.data.instructionBn,
      shape,
      perItemMarks: parsed.data.perItemMarks,
      defaultChoose: parsed.data.defaultChoose,
      defaultGroupDisplay: parsed.data.defaultGroupDisplay,
      order: parsed.data.order,
      isActive: parsed.data.isActive,
      targets: { create: mapped },
    },
  });

  await recordAudit({
    action: "taxonomy.section_type_created",
    entityType: "PrimarySectionType",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { key, label: parsed.data.label, targets: mapped },
  });

  refresh();
  return { success: t("{name} added.", { name: parsed.data.label }) };
}

export async function updateSectionType(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMasterAccess(PERMISSIONS.taxonomyManage);

  const sectionTypeId = text(formData, "sectionTypeId");
  const current = await db.primarySectionType.findUnique({
    where: { id: sectionTypeId },
    select: { id: true, key: true },
  });
  if (!current) return { error: t("Section type not found.") };

  const parsed = readFields(formData);
  if (!parsed.success) return { error: t.text(firstIssue(parsed.error)) };
  const shapeKey = parsed.data.shape;
  if (!isSectionShape(shapeKey)) {
    return { error: t("Choose how the question type prints.") };
  }

  const mapped = await validTargets(parsed.data.targets);
  if (!mapped) {
    return { error: t("Pick a subject that is linked to its class.") };
  }

  const shape = SHAPE_TO_DB[shapeKey] as PrimarySectionShape;
  await db.$transaction([
    db.primarySectionType.update({
      where: { id: current.id },
      data: {
        label: parsed.data.label,
        labelBn: parsed.data.labelBn,
        instruction: parsed.data.instruction,
        instructionBn: parsed.data.instructionBn,
        shape,
        perItemMarks: parsed.data.perItemMarks,
        defaultChoose: parsed.data.defaultChoose,
        defaultGroupDisplay: parsed.data.defaultGroupDisplay,
        order: parsed.data.order,
        isActive: parsed.data.isActive,
      },
    }),
    db.primarySectionTypeTarget.deleteMany({
      where: { sectionTypeId: current.id },
    }),
    db.primarySectionTypeTarget.createMany({
      data: mapped.map((target) => ({
        sectionTypeId: current.id,
        classId: target.classId,
        subjectId: target.subjectId,
      })),
    }),
  ]);

  await recordAudit({
    action: "taxonomy.section_type_updated",
    entityType: "PrimarySectionType",
    entityId: current.id,
    actorId: session.user.id,
    metadata: { key: current.key, targets: mapped },
  });

  refresh();
  return { success: t("{name} updated.", { name: parsed.data.label }) };
}

/** Saves only the class-subject availability shown in the assign drawer. */
export async function assignSectionTargets(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMasterAccess(PERMISSIONS.taxonomyManage);

  const sectionTypeId = text(formData, "sectionTypeId");
  const current = await db.primarySectionType.findUnique({
    where: { id: sectionTypeId },
    select: { id: true, key: true, label: true },
  });
  if (!current) return { error: t("Section type not found.") };

  const pairs = targets(formData);
  if (pairs.length === 0) {
    return { error: t("Pick at least one class and subject.") };
  }
  const mapped = await validTargets(pairs);
  if (!mapped) {
    return { error: t("Pick a subject that is linked to its class.") };
  }

  await db.$transaction([
    db.primarySectionTypeTarget.deleteMany({
      where: { sectionTypeId: current.id },
    }),
    db.primarySectionTypeTarget.createMany({
      data: mapped.map((target) => ({
        sectionTypeId: current.id,
        classId: target.classId,
        subjectId: target.subjectId,
      })),
    }),
  ]);

  await recordAudit({
    action: "taxonomy.section_type_targets_updated",
    entityType: "PrimarySectionType",
    entityId: current.id,
    actorId: session.user.id,
    metadata: { key: current.key, targets: mapped },
  });

  refresh();
  return { success: t("Assignments saved for {name}.", { name: current.label }) };
}

export async function toggleSectionType(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMasterAccess(PERMISSIONS.taxonomyManage);
  const sectionTypeId = text(formData, "sectionTypeId");
  const current = await db.primarySectionType.findUnique({
    where: { id: sectionTypeId },
    select: { id: true, label: true, isActive: true },
  });
  if (!current) return { error: t("Section type not found.") };

  await db.primarySectionType.update({
    where: { id: current.id },
    data: { isActive: !current.isActive },
  });
  await recordAudit({
    action: "taxonomy.section_type_toggled",
    entityType: "PrimarySectionType",
    entityId: current.id,
    actorId: session.user.id,
    metadata: { isActive: !current.isActive },
  });

  refresh();
  return {
    success: t("{name} {state}.", {
      name: current.label,
      state: current.isActive ? t("disabled") : t("enabled"),
    }),
  };
}

export async function deleteSectionType(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMasterAccess(PERMISSIONS.taxonomyManage);
  const sectionTypeId = text(formData, "sectionTypeId");
  const current = await db.primarySectionType.findUnique({
    where: { id: sectionTypeId },
    select: { id: true, key: true, label: true },
  });
  if (!current) return { error: t("Section type not found.") };

  const used = await db.question.count({
    where: {
      deletedAt: null,
      OR: [{ groupKind: current.key }, { questionTypeKey: current.key }],
    },
  });
  if (used > 0) {
    return {
      error: t("{name} is used by {count} saved questions. Disable it instead.", {
        name: current.label,
        count: used,
      }),
    };
  }

  await db.primarySectionType.delete({ where: { id: current.id } });
  await recordAudit({
    action: "taxonomy.section_type_deleted",
    entityType: "PrimarySectionType",
    entityId: current.id,
    actorId: session.user.id,
    metadata: { key: current.key, label: current.label },
  });

  refresh();
  return { success: t("{name} deleted.", { name: current.label }) };
}
