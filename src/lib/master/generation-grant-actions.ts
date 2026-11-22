"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function wholeNumber(formData: FormData, key: string) {
  const raw = text(formData, key);
  if (!/^\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : null;
}

function checked(formData: FormData, key: string) {
  return formData.get(key) === "1";
}

async function loadInstitution(institutionId: string) {
  if (!institutionId) return null;
  return db.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true },
  });
}

function refresh(institutionId: string) {
  revalidatePath(`/master/institutions/${institutionId}`);
}

export async function saveGenerationGrant(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireMasterAccess(PERMISSIONS.institutionManage);

  const institutionId = text(formData, "institutionId");
  const institution = await loadInstitution(institutionId);
  if (!institution) return { error: "Institution not found." };

  const curriculumQuestionsLimit = wholeNumber(
    formData,
    "curriculumQuestionsLimit",
  );
  if (curriculumQuestionsLimit === null || curriculumQuestionsLimit > 100_000) {
    return {
      error:
        "Curriculum questions per month must be a whole number from 0 to 100000.",
    };
  }
  const booksQuestionsLimit = wholeNumber(formData, "booksQuestionsLimit");
  if (booksQuestionsLimit === null || booksQuestionsLimit > 100_000) {
    return {
      error:
        "Textbook questions per month must be a whole number from 0 to 100000.",
    };
  }
  const curriculumEnabled = checked(formData, "curriculumEnabled");
  const booksEnabled = checked(formData, "booksEnabled");
  const runsLimit = wholeNumber(formData, "runsLimit");
  if (runsLimit === null || runsLimit > 10_000) {
    return { error: "Generation runs per month must be a whole number from 0 to 10000." };
  }

  const roleIds = [
    ...new Set(
      formData
        .getAll("roleIds")
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
  if (roleIds.length > 0) {
    const roles = await db.role.findMany({
      where: {
        id: { in: roleIds },
        scope: "INSTITUTION",
        OR: [{ institutionId: null }, { institutionId }],
      },
      select: { id: true },
    });
    if (roles.length !== roleIds.length) {
      return { error: "One of the chosen roles no longer exists. Reload and try again." };
    }
  }

  const requestedEnabled = text(formData, "enabled");
  const existing = await db.aiGenerationGrant.findUnique({
    where: { institutionId },
    select: { id: true, enabled: true },
  });

  const grant = await db.$transaction(async (tx) => {
    const saved = await tx.aiGenerationGrant.upsert({
      where: { institutionId },
      create: {
        institutionId,
        enabled: true,
        curriculumEnabled,
        curriculumQuestionsLimit,
        booksEnabled,
        booksQuestionsLimit,
        runsLimit,
        createdById: session.user.id,
        updatedById: session.user.id,
      },
      update: {
        curriculumEnabled,
        curriculumQuestionsLimit,
        booksEnabled,
        booksQuestionsLimit,
        runsLimit,
        ...(requestedEnabled === "1" || requestedEnabled === "0"
          ? { enabled: requestedEnabled === "1" }
          : {}),
        updatedById: session.user.id,
      },
      select: { id: true, enabled: true },
    });

    await tx.aiGenerationGrantRole.deleteMany({ where: { grantId: saved.id } });
    if (roleIds.length > 0) {
      await tx.aiGenerationGrantRole.createMany({
        data: roleIds.map((roleId) => ({ grantId: saved.id, roleId })),
      });
    }
    return saved;
  });

  await recordAudit({
    action: existing ? "generation.updated" : "generation.granted",
    entityType: "institution",
    entityId: institutionId,
    institutionId,
    actorId: session.user.id,
    metadata: {
      enabled: grant.enabled,
      curriculumEnabled,
      curriculumQuestionsLimit,
      booksEnabled,
      booksQuestionsLimit,
      runsLimit,
      roleIds,
    },
  });

  refresh(institutionId);

  if (existing && existing.enabled !== grant.enabled) {
    return {
      success: grant.enabled
        ? `AI generation resumed for ${institution.name}.`
        : `AI generation paused for ${institution.name}.`,
    };
  }
  return {
    success: existing
      ? `Generation limits saved for ${institution.name}.`
      : `AI generation granted to ${institution.name}.`,
  };
}

export async function revokeGenerationGrant(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireMasterAccess(PERMISSIONS.institutionManage);

  const institutionId = text(formData, "institutionId");
  const institution = await loadInstitution(institutionId);
  if (!institution) return { error: "Institution not found." };

  const result = await db.aiGenerationGrant.deleteMany({ where: { institutionId } });
  if (result.count === 0) return { error: "This institution has no generation access." };

  await recordAudit({
    action: "generation.revoked",
    entityType: "institution",
    entityId: institutionId,
    institutionId,
    actorId: session.user.id,
  });

  refresh(institutionId);
  return { success: `AI generation revoked for ${institution.name}.` };
}
