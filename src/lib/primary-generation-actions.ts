"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import type {
  PrimaryScanKind,
  PrimaryScanSectionDraft,
} from "@/lib/ai/primary-scan";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getT } from "@/i18n/server";
import { isPrimaryLevel } from "@/lib/group-kinds";
import { PERMISSIONS } from "@/lib/permissions";
import { appendSectionsToBank } from "@/lib/primary-bank";
import type { PrimaryScanCommitResult } from "@/lib/primary-scan-actions";
import { canMaster } from "@/lib/session";
import { requireWriteAccess } from "@/lib/subscription-access";
import {
  chaptersBelongTo,
  resolveClassSubjectForWrite,
} from "@/lib/taxonomy-alias";
import { can, requireTenant } from "@/lib/tenant";

type PrimaryGenerationOutput = {
  primary?: boolean;
  classId?: string;
  classSubjectId?: string;
  sections?: PrimaryScanSectionDraft[];
  allowedKinds?: PrimaryScanKind[];
  committedSections?: string[];
  committedAt?: string;
};

/** The review screen of a curriculum run that wrote primary sections. */
export type PrimaryGenerationSectionInput = {
  groupKind: string;
  items: PrimaryScanSectionDraft["items"];
};

/**
 * Appends the reviewed sections of a generated primary run to the primary bank
 * of the same surface that ran it: the master bank for the master screen, the
 * institution bank for an institution run.
 */
async function commitPrimarySections(
  scope: "master" | "institution",
  jobId: string,
  sections: PrimaryGenerationSectionInput[],
): Promise<PrimaryScanCommitResult> {
  const t = await getT();

  let institutionId: string | null = null;
  let actorId: string | null = null;

  if (scope === "master") {
    const session = await auth();
    if (!session?.user?.id || !canMaster(session, PERMISSIONS.questionGenerate)) {
      return {
        ok: false,
        committed: false,
        error: t("You do not have permission to create questions."),
        sections: [],
      };
    }
    actorId = session.user.id;
  } else {
    const tenant = await requireTenant();
    if (
      !can(tenant, PERMISSIONS.questionImport) ||
      !can(tenant, PERMISSIONS.questionCreate)
    ) {
      return {
        ok: false,
        committed: false,
        error: t("You do not have permission to create questions."),
        sections: [],
      };
    }
    const write = await requireWriteAccess(tenant.institution.id);
    if (!write.ok) {
      return {
        ok: false,
        committed: false,
        error: t.text(write.error),
        sections: [],
      };
    }
    institutionId = tenant.institution.id;
    actorId = tenant.user.id;
  }

  const job = await db.aiJob.findFirst({
    where: { id: jobId, kind: "GENERATE_QUESTIONS", institutionId },
    select: { id: true, output: true },
  });
  if (!job) {
    return {
      ok: false,
      committed: false,
      error: t("That generation could not be found."),
      sections: [],
    };
  }

  const output = (job.output ?? {}) as Partial<PrimaryGenerationOutput>;
  if (output.committedAt) {
    return { ok: true, committed: true, sections: [] };
  }
  if (
    output.primary !== true ||
    !output.classId ||
    !output.classSubjectId
  ) {
    return {
      ok: false,
      committed: false,
      error: t("That generation could not be read."),
      sections: [],
    };
  }

  const link = await resolveClassSubjectForWrite(
    output.classId,
    output.classSubjectId,
  );
  if (!link.ok) {
    return {
      ok: false,
      committed: false,
      error: t.text(link.error),
      sections: [],
    };
  }
  const classroom = await db.class.findUnique({
    where: { id: link.link.classId },
    select: { level: true },
  });
  if (!classroom || !isPrimaryLevel(classroom.level)) {
    return {
      ok: false,
      committed: false,
      error: t("Primary sections are only for classes 1 to 5."),
      sections: [],
    };
  }

  const requested = Array.isArray(sections) ? sections : [];
  if (requested.length === 0) {
    return {
      ok: false,
      committed: false,
      error: t("Choose at least one section to add."),
      sections: [],
    };
  }

  const allowed = new Map(
    (output.allowedKinds ?? []).map((kind) => [kind.key, kind]),
  );
  const chapterIds = requested.flatMap((section) =>
    (Array.isArray(section.items) ? section.items : [])
      .map((item) => (typeof item?.chapterId === "string" ? item.chapterId : ""))
      .filter(Boolean),
  );
  if (!(await chaptersBelongTo(chapterIds, link.link.id))) {
    return {
      ok: false,
      committed: false,
      error: t("One of the chosen chapters does not belong to the chosen subject."),
      sections: [],
    };
  }

  const { results, savedKinds, added } = await appendSectionsToBank({
    scope,
    classId: link.link.classId,
    link: link.link,
    level: classroom.level,
    requested,
    allowed,
    alreadyCommitted: new Set(output.committedSections ?? []),
  });

  const failures = results.filter((result) => result.error);
  const committed = failures.length === 0;
  const nextCommitted = Array.from(
    new Set([...(output.committedSections ?? []), ...savedKinds]),
  );

  await db.aiJob.update({
    where: { id: job.id },
    data: {
      output: {
        ...output,
        committedSections: nextCommitted,
        committedAt: committed ? new Date().toISOString() : output.committedAt,
      } as unknown as Prisma.InputJsonValue,
    },
  });

  if (added > 0) {
    await recordAudit({
      action: "question.created",
      entityType: "AiJob",
      entityId: job.id,
      institutionId,
      actorId,
      metadata: {
        source: "curriculum",
        sections: results.length,
        items: added,
      },
    });
  }

  if (scope === "master") {
    revalidatePath("/master/generate");
    revalidatePath("/master/questions");
  } else {
    revalidatePath("/add");
    revalidatePath("/library");
    revalidatePath("/papers");
  }
  revalidatePath(
    scope === "master" ? `/master/generate/${job.id}` : `/add/generate/${job.id}`,
  );

  return {
    ok: committed,
    committed,
    error: committed ? undefined : t("Some sections could not be saved."),
    sections: results,
  };
}

/** The master curriculum review screen saves into the master primary bank. */
export async function commitPrimaryGeneration(input: {
  jobId: string;
  sections: PrimaryGenerationSectionInput[];
}): Promise<PrimaryScanCommitResult> {
  return commitPrimarySections("master", input.jobId, input.sections);
}

/** An institution curriculum review screen saves into its own primary bank. */
export async function commitInstitutionPrimaryGeneration(input: {
  jobId: string;
  sections: PrimaryGenerationSectionInput[];
}): Promise<PrimaryScanCommitResult> {
  return commitPrimarySections("institution", input.jobId, input.sections);
}
