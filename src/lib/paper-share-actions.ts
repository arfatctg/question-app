"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { canAccessPaper, resolvePaperScope } from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { resolveBaseUrl } from "@/lib/request-url";
import { getTenantContext, tenantViewer } from "@/lib/tenant";

export type PaperShareLinkResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

export type RevokePaperShareLinkResult =
  | { ok: true }
  | { ok: false; error: string };

function newShareToken() {
  return randomBytes(24).toString("base64url");
}

async function authorize(paperId: string) {
  const tenant = await getTenantContext();
  if (!tenant) {
    return { ok: false as const, error: "Your session expired. Sign in again." };
  }

  const viewer = tenantViewer(tenant);
  const scope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperUpdate,
  );
  if (!scope) {
    return {
      ok: false as const,
      error: "You do not have permission to share papers.",
    };
  }

  const paper = await db.paper.findFirst({
    where: {
      id: paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      institutionId: true,
      createdById: true,
      classId: true,
      subjectId: true,
      shareToken: true,
    },
  });
  if (!paper || !canAccessPaper(viewer, scope, paper)) {
    return { ok: false as const, error: "This paper is unavailable." };
  }

  return { ok: true as const, tenant, paper };
}

export async function createPaperShareLink(
  paperId: string,
): Promise<PaperShareLinkResult> {
  const auth = await authorize(paperId);
  if (!auth.ok) return { ok: false, error: auth.error };

  let token = auth.paper.shareToken;

  if (!token) {
    for (let attempt = 0; attempt < 3 && !token; attempt += 1) {
      const candidate = newShareToken();
      try {
        await db.paper.update({
          where: { id: auth.paper.id },
          data: { shareToken: candidate },
        });
        token = candidate;
      } catch (error) {
        if ((error as { code?: string }).code !== "P2002") throw error;
      }
    }

    if (!token) {
      return { ok: false, error: "Could not create a link. Try again." };
    }

    await recordAudit({
      action: "paper.share_link_created",
      entityType: "Paper",
      entityId: auth.paper.id,
      institutionId: auth.tenant.institution.id,
      actorId: auth.tenant.user.id,
      // The token itself is a bearer credential — never store it in the log.
      metadata: {},
    });
  }

  revalidatePath(`/papers/${auth.paper.id}/edit`);
  return {
    ok: true,
    url: `${await resolveBaseUrl()}/share/papers/${token}`,
  };
}

export async function revokePaperShareLink(
  paperId: string,
): Promise<RevokePaperShareLinkResult> {
  const auth = await authorize(paperId);
  if (!auth.ok) return { ok: false, error: auth.error };

  if (auth.paper.shareToken) {
    await db.paper.update({
      where: { id: auth.paper.id },
      data: { shareToken: null },
    });
    await recordAudit({
      action: "paper.share_link_revoked",
      entityType: "Paper",
      entityId: auth.paper.id,
      institutionId: auth.tenant.institution.id,
      actorId: auth.tenant.user.id,
      metadata: {},
    });
  }

  revalidatePath(`/papers/${auth.paper.id}/edit`);
  return { ok: true };
}
