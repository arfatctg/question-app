"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { getT } from "@/i18n/server";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { canMaster } from "@/lib/session";
import { requireWriteAccess } from "@/lib/subscription-access";
import { requirePermission, requireTenant } from "@/lib/tenant";

import {
  categoriesForScope,
  expandSelection,
  isCategoryKey,
} from "@/lib/backup/categories";
import { deleteBackupJob, startBackupJob } from "@/lib/backup/exporter";
import { deleteRestoreJob, startRestoreJob } from "@/lib/backup/restorer";
import type {
  BackupCategoryKey,
  TransferScope,
  TransferTarget,
} from "@/lib/backup/types";

type Acting = { actorId: string; label: string };

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function scopeOf(formData: FormData): TransferScope {
  return text(formData, "scope") === "PLATFORM" ? "PLATFORM" : "INSTITUTION";
}

function pickedCategories(formData: FormData, scope: TransferScope) {
  const allowed = new Set(categoriesForScope(scope).map((category) => category.key));
  const picked: BackupCategoryKey[] = [];

  for (const raw of formData.getAll("category")) {
    if (typeof raw !== "string" || !isCategoryKey(raw) || !allowed.has(raw)) {
      return { error: "That category cannot be included here." } as const;
    }
    if (!picked.includes(raw)) picked.push(raw);
  }

  if (picked.length === 0) {
    return { error: "Tick at least one category." } as const;
  }

  return { categories: picked } as const;
}

function jobPath(scope: TransferScope, id: string) {
  return scope === "PLATFORM"
    ? `/master/backup/${id}`
    : `/settings/backup/${id}`;
}

function refresh() {
  revalidatePath("/settings/backup");
  revalidatePath("/master/backup");
}

async function asInstitution(): Promise<TransferTarget> {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.settingsManage);
  return { scope: "INSTITUTION", institutionId: tenant.institution.id };
}

async function asPlatform(): Promise<TransferTarget> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master/backup");
  if (!canMaster(session, PERMISSIONS.settingsManage)) {
    redirect("/master?denied=1");
  }
  return { scope: "PLATFORM", institutionId: null };
}

async function acting(target: TransferTarget): Promise<Acting> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  if (target.scope === "INSTITUTION" && target.institutionId) {
    const tenant = await requireTenant();
    return {
      actorId: session.user.id,
      label: tenant.institution.name,
    };
  }

  return { actorId: session.user.id, label: "Platform" };
}

async function targeted(formData: FormData): Promise<TransferTarget> {
  return scopeOf(formData) === "PLATFORM" ? asPlatform() : asInstitution();
}

/* ------------------------------------------------------------------ */
/* Backup                                                              */
/* ------------------------------------------------------------------ */

export async function startBackup(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const target = await targeted(formData);
  const picked = pickedCategories(formData, target.scope);
  if ("error" in picked) return { error: t.text(picked.error) };

  const who = await acting(target);
  const limit = checkRateLimit(`backup:start:${who.actorId}`, RATE_LIMITS.backupStart);
  if (!limit.ok) {
    return {
      error: t("Too many backups started. Try again in {seconds} seconds.", {
        seconds: retryAfterSeconds(limit),
      }),
    };
  }

  const categories = expandSelection(target.scope, picked.categories);
  const job = await startBackupJob({
    target,
    categories,
    actorId: who.actorId,
    label: who.label,
  });

  refresh();
  redirect(jobPath(target.scope, job.id));
}

/* ------------------------------------------------------------------ */
/* Restore                                                             */
/* ------------------------------------------------------------------ */

export async function startRestore(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const target = await targeted(formData);
  const jobId = text(formData, "jobId");
  if (!jobId) return { error: t("Choose a backup file to restore.") };

  const job = await db.dataTransferJob.findUnique({ where: { id: jobId } });
  if (!job || job.kind !== "RESTORE") {
    return {
      error: t("That uploaded backup no longer exists. Choose the file again."),
    };
  }
  if (job.scope !== target.scope || job.institutionId !== target.institutionId) {
    return { error: t("That uploaded backup does not belong here.") };
  }

  if (target.institutionId) {
    const write = await requireWriteAccess(target.institutionId);
    if (!write.ok) return { error: t.text(write.error) };
  }

  const picked = pickedCategories(formData, target.scope);
  if ("error" in picked) return { error: t.text(picked.error) };

  if (text(formData, "acknowledged") !== "yes") {
    return {
      error: t("Tick the box to confirm this replaces the selected data."),
    };
  }

  const who = await acting(target);
  const limit = checkRateLimit(
    `restore:start:${who.actorId}`,
    RATE_LIMITS.restoreStart,
  );
  if (!limit.ok) {
    return {
      error: t("Too many restores started. Try again in {seconds} seconds.", {
        seconds: retryAfterSeconds(limit),
      }),
    };
  }

  const result = await startRestoreJob({
    jobId,
    categories: picked.categories,
    actorId: who.actorId,
  });
  if (!result.ok) return { error: t.text(result.error) };

  refresh();
  revalidatePath("/", "layout");
  redirect(jobPath(target.scope, result.id));
}

/* ------------------------------------------------------------------ */
/* Resume, cancel, delete                                              */
/* ------------------------------------------------------------------ */

async function ownedJob(formData: FormData) {
  const jobId = text(formData, "jobId");
  const job = jobId
    ? await db.dataTransferJob.findUnique({ where: { id: jobId } })
    : null;
  if (!job) return null;

  const target =
    job.institutionId === null
      ? await asPlatform()
      : await asInstitution();

  if (
    target.scope !== (job.scope === "PLATFORM" ? "PLATFORM" : "INSTITUTION") ||
    target.institutionId !== job.institutionId
  ) {
    return null;
  }

  return job;
}

export async function resumeJob(formData: FormData): Promise<void> {
  const job = await ownedJob(formData);
  if (!job) return;
  if (job.status !== "FAILED" && job.status !== "CANCELLED") return;

  await db.dataTransferJob.update({
    where: { id: job.id },
    data: {
      status: "QUEUED",
      error: null,
      finishedAt: null,
      ...(job.kind === "BACKUP" ? { doneSteps: 1 } : {}),
    },
  });

  refresh();
  redirect(jobPath(job.scope === "PLATFORM" ? "PLATFORM" : "INSTITUTION", job.id));
}

export async function cancelJob(formData: FormData): Promise<void> {
  const job = await ownedJob(formData);
  if (!job) return;
  if (job.status !== "QUEUED" && job.status !== "RUNNING") return;

  await db.dataTransferJob.update({
    where: { id: job.id },
    data: { status: "CANCELLED", finishedAt: new Date() },
  });

  refresh();
}

export async function deleteJob(formData: FormData): Promise<void> {
  const job = await ownedJob(formData);
  if (!job) return;
  if (job.status === "RUNNING") return;

  if (job.kind === "BACKUP") await deleteBackupJob(job.id);
  else await deleteRestoreJob(job.id);

  refresh();
  revalidatePath("/", "layout");
  redirect(
    job.scope === "PLATFORM" ? "/master/backup" : "/settings/backup",
  );
}
