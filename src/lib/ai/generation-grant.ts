import { cache } from "react";
import { db } from "@/lib/db";
import type { TenantContext } from "@/lib/tenant";

export type GenerationGrant = {
  enabled: boolean;
  questionsLimit: number;
  runsLimit: number;
  roleIds: string[];
};

export const loadGenerationGrant = cache(
  async (institutionId: string): Promise<GenerationGrant | null> => {
    const grant = await db.aiGenerationGrant.findUnique({
      where: { institutionId },
      select: {
        enabled: true,
        questionsLimit: true,
        runsLimit: true,
        roles: { select: { roleId: true } },
      },
    });
    if (!grant) return null;

    return {
      enabled: grant.enabled,
      questionsLimit: grant.questionsLimit,
      runsLimit: grant.runsLimit,
      roleIds: grant.roles.map((role) => role.roleId),
    };
  },
);

/** null when the member may generate; otherwise why they may not. */
export async function generationDenial(
  tenant: TenantContext,
): Promise<string | null> {
  if (tenant.user.isPlatformAdmin) return null;

  const grant = await loadGenerationGrant(tenant.institution.id);
  if (!grant) {
    return "AI question generation has not been enabled for this institution yet.";
  }
  if (!grant.enabled) {
    return "AI question generation is paused for this institution.";
  }
  if (!tenant.membership) {
    return "Only staff of this institution can generate questions.";
  }

  const membership = await db.membership.findUnique({
    where: { id: tenant.membership.id },
    select: { roleId: true },
  });
  if (!membership?.roleId || !grant.roleIds.includes(membership.roleId)) {
    return "Your role cannot generate questions with AI. Ask your institution admin for access.";
  }

  return null;
}
