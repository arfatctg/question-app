import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { backupFileName, BACKUP_EXTENSION } from "@/lib/backup/format";
import { ingestBackup, newRestoreId } from "@/lib/backup/restorer";
import { sameOrigin } from "@/lib/backup/route-guard";
import type { TransferScope } from "@/lib/backup/types";
import { logger } from "@/lib/logger";
import { PERMISSIONS } from "@/lib/permissions";
import { checkRateLimit, RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { canMaster } from "@/lib/session";
import { requireWriteAccess } from "@/lib/subscription-access";
import { can, getTenantContext } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The file arrives as the raw request body, so nothing is buffered in memory. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "That request came from another site." }, { status: 403 });
  }

  const scope: TransferScope =
    new URL(request.url).searchParams.get("scope") === "PLATFORM"
      ? "PLATFORM"
      : "INSTITUTION";

  let institutionId: string | null = null;
  let actorId: string;
  let label: string;

  if (scope === "PLATFORM") {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Sign in again to continue." }, { status: 401 });
    }
    if (!canMaster(session, PERMISSIONS.settingsManage)) {
      return NextResponse.json({ error: "You cannot restore platform data." }, { status: 403 });
    }
    actorId = session.user.id;
    label = "Platform";
  } else {
    const tenant = await getTenantContext();
    if (!tenant) {
      return NextResponse.json({ error: "Sign in again to continue." }, { status: 401 });
    }
    if (!can(tenant, PERMISSIONS.settingsManage)) {
      return NextResponse.json({ error: "You cannot restore this institute's data." }, { status: 403 });
    }
    const write = await requireWriteAccess(tenant.institution.id);
    if (!write.ok) {
      return NextResponse.json({ error: write.error }, { status: 403 });
    }
    actorId = tenant.user.id;
    institutionId = tenant.institution.id;
    label = tenant.institution.name;
  }

  const limit = checkRateLimit(`restore:upload:${actorId}`, RATE_LIMITS.restoreStart);
  if (!limit.ok) {
    const seconds = retryAfterSeconds(limit);
    return NextResponse.json(
      { error: `Too many uploads. Try again in ${seconds} seconds.` },
      { status: 429, headers: { "Retry-After": String(seconds) } },
    );
  }

  if (!request.body) {
    return NextResponse.json({ error: "The upload was empty." }, { status: 400 });
  }

  const jobId = newRestoreId();
  const result = await ingestBackup({
    jobId,
    scope,
    institutionId,
    body: request.body,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  const { manifest } = result;
  const uploadedName = fileLabel(request);

  const job = await db.dataTransferJob.create({
    data: {
      id: jobId,
      kind: "RESTORE",
      status: "QUEUED",
      scope,
      institutionId,
      categories: manifest.categories,
      phase: "prepare",
      totalSteps: 0,
      doneSteps: 0,
      rowCounts: manifest.counts,
      fileName: uploadedName ?? backupFileName(label, new Date(manifest.createdAt)),
      fileSize: manifest.sizeBytes,
      actorId,
      meta: {
        manifest,
        warnings: manifest.warnings,
        written: {},
        skipped: 0,
        acknowledged: false,
      },
    },
    select: { id: true },
  });

  logger.info("restore.uploaded", {
    jobId: job.id,
    scope,
    institutionId,
    size: manifest.sizeBytes,
    categories: manifest.categories,
  });

  return NextResponse.json({ jobId: job.id, manifest });
}

function fileLabel(request: Request) {
  const raw = request.headers.get("x-file-name");
  if (!raw) return null;
  try {
    const name = decodeURIComponent(raw).replace(/[\\/\r\n]+/g, "-").trim();
    if (!name || name.length > 160) return null;
    return name.slice(-BACKUP_EXTENSION.length).toLowerCase() === BACKUP_EXTENSION
      ? name
      : `${name}${BACKUP_EXTENSION}`;
  } catch {
    return null;
  }
}
