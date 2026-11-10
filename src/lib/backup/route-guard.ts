import { NextResponse } from "next/server";
import type { DataTransferJob } from "@prisma/client";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { canMaster } from "@/lib/session";
import { requireWriteAccess } from "@/lib/subscription-access";
import { can, getTenantContext } from "@/lib/tenant";

export function sameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    const given = new URL(origin).host;
    const host = request.headers.get("host");
    if (host && given === host) return true;
    const configured = process.env.APP_URL;
    return Boolean(configured && new URL(configured).host === given);
  } catch {
    return false;
  }
}

function refuse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export type TransferGuard =
  | {
      ok: true;
      job: DataTransferJob;
      actorId: string;
      institutionId: string | null;
    }
  | { ok: false; response: NextResponse };

/** Job ids from another tenant answer 404, never 403 — they must not be probeable. */
export async function transferJobRequest(
  request: Request,
  jobId: string,
): Promise<TransferGuard> {
  if (!sameOrigin(request)) {
    return { ok: false, response: refuse("That request came from another site.", 403) };
  }

  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, response: refuse("Sign in again to continue.", 401) };
  }

  const job = await db.dataTransferJob.findUnique({ where: { id: jobId } });
  if (!job) {
    return { ok: false, response: refuse("That job does not exist.", 404) };
  }

  if (job.institutionId === null) {
    if (!canMaster(session, PERMISSIONS.settingsManage)) {
      return { ok: false, response: refuse("That job does not exist.", 404) };
    }
    return { ok: true, job, actorId: session.user.id, institutionId: null };
  }

  const tenant = await getTenantContext();
  if (
    !tenant ||
    tenant.institution.id !== job.institutionId ||
    !can(tenant, PERMISSIONS.settingsManage)
  ) {
    return { ok: false, response: refuse("That job does not exist.", 404) };
  }

  return {
    ok: true,
    job,
    actorId: tenant.user.id,
    institutionId: tenant.institution.id,
  };
}

/** A restore writes rows, so an expired subscription blocks it; a backup does not. */
export async function requireTransferWriteAccess(
  institutionId: string | null,
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  if (institutionId === null) return { ok: true };
  const access = await requireWriteAccess(institutionId);
  if (!access.ok) {
    return { ok: false, response: refuse(access.error, 403) };
  }
  return { ok: true };
}
