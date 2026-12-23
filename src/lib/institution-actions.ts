"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getT } from "@/i18n/server";
import type { Translate } from "@/i18n/translate";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";
import {
  INSTITUTION_TYPES,
  mergeEnabledClassLevels,
} from "@/lib/institution-types";
import { PERMISSIONS } from "@/lib/permissions";
import { storeUpload } from "@/lib/storage";
import { requireWriteAccess } from "@/lib/subscription-access";
import { classSubjectPairs } from "@/lib/taxonomy-alias";
import { can, requirePermission, requireTenant } from "@/lib/tenant";

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Brand colour must be a hex value like #276500.");

const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter the institution name.").max(120),
  nameBn: z.string().trim().max(120).optional(),
  type: z.enum(INSTITUTION_TYPES),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(160)
    .optional()
    .or(z.literal("")),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
  principalName: z.string().trim().max(120).optional(),
  website: z.string().trim().max(200).optional(),
  timezone: z.string().trim().max(60).optional(),
});

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function firstIssue(error: z.ZodError, t: Translate) {
  const message = error.issues[0]?.message;
  return message ? t.text(message) : t("Please check the values and try again.");
}

function validTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

async function lapsedPlan(institutionId: string) {
  const write = await requireWriteAccess(institutionId);
  return write.ok ? null : write.error;
}

function refreshInstitution() {
  revalidatePath("/institute");
  revalidatePath("/home");
  revalidatePath("/settings");
  revalidatePath("/profile");
}

/**
 * Profile edits are always scoped to the tenant resolved from the session —
 * `institutionId` is never read from the form, so a crafted request cannot
 * reach another institution.
 */
export async function updateInstitutionProfile(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const t = await getT();
  requirePermission(tenant, PERMISSIONS.settingsManage);
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };
  const institutionId = tenant.institution.id;

  const parsed = profileSchema.safeParse({
    name: text(formData, "name"),
    nameBn: text(formData, "nameBn"),
    type: text(formData, "type"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    address: text(formData, "address"),
    principalName: text(formData, "principalName"),
    website: text(formData, "website"),
    timezone: text(formData, "timezone"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error, t) };

  const timezone = parsed.data.timezone || "Asia/Dhaka";
  if (!validTimeZone(timezone)) {
    return { error: t("Choose a valid timezone.") };
  }

  let nextLevels: number[] | null | undefined;
  const levelsRaw = text(formData, "enabledClassLevels");
  if (levelsRaw) {
    try {
      const arr = JSON.parse(levelsRaw);
      if (Array.isArray(arr)) {
        nextLevels = arr.map((v) => Number(v));
      }
    } catch {
      nextLevels = undefined;
    }
  }

  const existingInst =
    nextLevels !== undefined
      ? await db.institution.findUnique({
          where: { id: institutionId },
          select: { settings: true },
        })
      : null;

  await db.institution.update({
    where: { id: institutionId },
    data: {
      name: parsed.data.name,
      nameBn: parsed.data.nameBn || null,
      type: parsed.data.type,
      email: parsed.data.email || null,
      phone: parsed.data.phone || null,
      address: parsed.data.address || null,
      principalName: parsed.data.principalName || null,
      website: parsed.data.website || null,
      timezone,
      ...(nextLevels !== undefined
        ? {
            settings: mergeEnabledClassLevels(
              existingInst?.settings,
              nextLevels,
            ) as object,
          }
        : {}),
    },
  });

  await recordAudit({
    action: "institution.profile_updated",
    entityType: "Institution",
    entityId: institutionId,
    institutionId,
    actorId: tenant.user.id,
    metadata: { name: parsed.data.name },
  });

  refreshInstitution();
  return { success: t("Institution profile saved.") };
}

export async function updateInstitutionTheme(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const t = await getT();
  requirePermission(tenant, PERMISSIONS.settingsManage);
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };
  const institutionId = tenant.institution.id;

  const brandColor = hexColor.safeParse(text(formData, "brandColor"));
  if (!brandColor.success) {
    return { error: firstIssue(brandColor.error, t) };
  }

  await db.institution.update({
    where: { id: institutionId },
    data: { brandColor: brandColor.data.toLowerCase() },
  });

  await recordAudit({
    action: "institution.theme_updated",
    entityType: "Institution",
    entityId: institutionId,
    institutionId,
    actorId: tenant.user.id,
    metadata: { brandColor: brandColor.data.toLowerCase() },
  });

  refreshInstitution();
  return { success: t("Brand colour saved.") };
}

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export async function uploadInstitutionLogo(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const t = await getT();
  requirePermission(tenant, PERMISSIONS.settingsManage);
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };

  const file = formData.get("logo");
  if (!(file instanceof File)) return { error: t("Choose a logo image.") };

  const stored = await storeUpload(file, "institutions", {
    maxBytes: MAX_LOGO_BYTES,
  });
  if (!stored.ok) return { error: t.text(stored.error) };

  await db.institution.update({
    where: { id: tenant.institution.id },
    data: { logoUrl: stored.file.url },
  });

  await recordAudit({
    action: "institution.logo_updated",
    entityType: "Institution",
    entityId: tenant.institution.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      key: stored.file.key,
      size: stored.file.size,
      mimeType: stored.file.mimeType,
    },
  });

  refreshInstitution();
  return { success: t("Logo updated.") };
}

export async function removeInstitutionLogo(): Promise<ActionState> {
  const tenant = await requireTenant();
  const t = await getT();
  requirePermission(tenant, PERMISSIONS.settingsManage);
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };

  await db.institution.update({
    where: { id: tenant.institution.id },
    data: { logoUrl: null },
  });

  await recordAudit({
    action: "institution.logo_removed",
    entityType: "Institution",
    entityId: tenant.institution.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
  });

  refreshInstitution();
  return { success: t("Logo removed.") };
}

const MAX_ASSIGNMENTS = 200;

const assignmentCellsSchema = z
  .array(
    z.object({
      classId: z.string().min(1),
      subjectId: z.string().min(1),
    }),
  )
  .max(MAX_ASSIGNMENTS);

async function offeredPairs(cells: { classId: string; subjectId: string }[]) {
  const [classes, subjects, pairs] = await Promise.all([
    db.class.findMany({
      where: { id: { in: [...new Set(cells.map((c) => c.classId))] }, isActive: true },
      select: { id: true },
    }),
    db.subject.findMany({
      where: { id: { in: [...new Set(cells.map((c) => c.subjectId))] }, isActive: true },
      select: { id: true },
    }),
    classSubjectPairs(),
  ]);

  const validClasses = new Set(classes.map((item) => item.id));
  const validSubjects = new Set(subjects.map((item) => item.id));
  const validPairs = new Set(pairs.map((pair) => `${pair.classId}:${pair.subjectId}`));

  return cells.every(
    (cell) =>
      validClasses.has(cell.classId) &&
      validSubjects.has(cell.subjectId) &&
      validPairs.has(`${cell.classId}:${cell.subjectId}`),
  );
}

/**
 * Which classes and subjects a staff member teaches. Drives the ASSIGNED
 * paper scope, so it is read fresh on every request rather than snapshotted
 * into the session like role permissions.
 */
export async function saveTeachingAssignments(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  const t = await getT();
  if (!can(tenant, PERMISSIONS.staffManage)) {
    return { error: t("You do not have permission to change assignments.") };
  }
  const lapsed = await lapsedPlan(tenant.institution.id);
  if (lapsed) return { error: lapsed };

  const membershipId = text(formData, "membershipId");
  if (!membershipId) return { error: t("Choose a staff member.") };

  let cells: { classId: string; subjectId: string }[];
  try {
    cells = assignmentCellsSchema.parse(
      JSON.parse(text(formData, "cells") || "[]"),
    );
  } catch {
    return { error: t("Choose classes and subjects to assign.") };
  }

  const membership = await db.membership.findFirst({
    where: {
      id: membershipId,
      institutionId: tenant.institution.id,
      status: "ACTIVE",
    },
    select: { id: true, userId: true },
  });
  if (!membership) return { error: t("That staff member is unavailable.") };

  const unique = [
    ...new Map(
      cells.map((cell) => [`${cell.classId}:${cell.subjectId}`, cell]),
    ).values(),
  ];

  if (unique.length && !(await offeredPairs(unique))) {
    return {
      error: t(
        "One of the selected class and subject combinations is not offered.",
      ),
    };
  }

  await db.$transaction([
    db.teachingAssignment.deleteMany({ where: { membershipId: membership.id } }),
    ...(unique.length
      ? [
          db.teachingAssignment.createMany({
            data: unique.map((cell) => ({
              membershipId: membership.id,
              classId: cell.classId,
              subjectId: cell.subjectId,
            })),
          }),
        ]
      : []),
  ]);

  await recordAudit({
    action: "staff.assignments_updated",
    entityType: "Membership",
    entityId: membership.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { count: unique.length, userId: membership.userId },
  });

  revalidatePath("/settings/team");
  revalidatePath("/exams");
  revalidatePath("/papers");
  revalidatePath("/create");
  return {
    success:
      unique.length === 0
        ? t("Assignments cleared.")
        : t.plural(unique.length, {
            one: "Assigned {count} class and subject combination.",
            other: "Assigned {count} class and subject combinations.",
          }),
  };
}
