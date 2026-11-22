import { cache } from "react";
import { getBooksEnabled } from "@/lib/platform-settings";
import { db } from "@/lib/db";
import type { TenantContext } from "@/lib/tenant";

export type GenerationSource = "curriculum" | "books";

export type GenerationGrant = {
  enabled: boolean;
  curriculumEnabled: boolean;
  curriculumQuestionsLimit: number;
  booksEnabled: boolean;
  booksQuestionsLimit: number;
  runsLimit: number;
  roleIds: string[];
};

export const loadGenerationGrant = cache(
  async (institutionId: string): Promise<GenerationGrant | null> => {
    const grant = await db.aiGenerationGrant.findUnique({
      where: { institutionId },
      select: {
        enabled: true,
        curriculumEnabled: true,
        curriculumQuestionsLimit: true,
        booksEnabled: true,
        booksQuestionsLimit: true,
        runsLimit: true,
        roles: { select: { roleId: true } },
      },
    });
    if (!grant) return null;

    return {
      enabled: grant.enabled,
      curriculumEnabled: grant.curriculumEnabled,
      curriculumQuestionsLimit: grant.curriculumQuestionsLimit,
      booksEnabled: grant.booksEnabled,
      booksQuestionsLimit: grant.booksQuestionsLimit,
      runsLimit: grant.runsLimit,
      roleIds: grant.roles.map((role) => role.roleId),
    };
  },
);

/**
 * null when the member may generate; otherwise why they may not. Passing a
 * source also checks that source's switch (and the platform textbook setting),
 * which is what the generate screens and their source APIs ask for. Reviewing
 * and committing an existing run only checks the general grant, so pausing a
 * source never strands a run that was already paid for.
 */
export async function generationDenial(
  tenant: TenantContext,
  source?: GenerationSource,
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

  if (source === "books") {
    if (!(await getBooksEnabled())) {
      return "Textbook generation is turned off on this platform.";
    }
    if (!grant.booksEnabled) {
      return "Textbook generation is turned off for this institution.";
    }
  }
  if (source === "curriculum" && !grant.curriculumEnabled) {
    return "Curriculum generation is turned off for this institution.";
  }

  return null;
}
