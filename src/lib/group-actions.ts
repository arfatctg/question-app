"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { generationDenial } from "@/lib/ai/generation-grant";
import { generateGroupItems as callGroupGeneration } from "@/lib/ai/generate";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import {
  groupKindDef,
  isGroupLayout,
  isPrimaryLevel,
  sectionMarks,
  type GroupItem,
  type GroupLayout,
} from "@/lib/group-kinds";
import { loadSectionTypes, sectionTypeForTarget } from "@/lib/section-types";
import { canAccessPaper, resolvePaperScope } from "@/lib/paper-access";
import { buildQuestionSnapshot } from "@/lib/paper-queries";
import type { PaperQuestionSnapshot } from "@/lib/paper-types";
import { clampItemMarks } from "@/lib/paper-utils";
import { PERMISSIONS } from "@/lib/permissions";
import { consumeQuota, QUOTA, releaseQuota } from "@/lib/quota";
import { buildSearchText, parseQuestionPayload } from "@/lib/questions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { requireWriteAccess } from "@/lib/subscription-access";
import {
  chaptersBelongTo,
  resolveClassSubject,
} from "@/lib/taxonomy-alias";
import {
  getTenantContext,
  tenantViewer,
  type TenantContext,
} from "@/lib/tenant";

const snapshotSelect = {
  id: true,
  type: true,
  language: true,
  marks: true,
  payload: true,
  fingerprint: true,
  source: true,
  version: true,
  classId: true,
  subjectId: true,
  classSubjectId: true,
  chapterId: true,
  lessonId: true,
  institutionId: true,
  createdById: true,
} satisfies Prisma.QuestionSelect;

type OpenPaper =
  | {
      ok: true;
      tenant: TenantContext;
      paper: {
        id: string;
        classId: string;
        subjectId: string;
        paperType: string;
        level: number;
      };
    }
  | { ok: false; error: string };

/**
 * A section may only be edited inside a primary (MIXED) paper of a class 1–5
 * whose class·subject link exists.
 */
async function openPrimaryPaper(paperId: string): Promise<OpenPaper> {
  const t = await getT();
  const tenant = await getTenantContext();
  if (!tenant) {
    return { ok: false, error: t("Your session expired. Sign in again.") };
  }

  const viewer = tenantViewer(tenant);
  const scope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperUpdate,
  );
  const paper = await db.paper.findFirst({
    where: {
      id: paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      classId: true,
      subjectId: true,
      paperType: true,
      status: true,
      institutionId: true,
      createdById: true,
    },
  });
  if (!paper || !canAccessPaper(viewer, scope, paper)) {
    return { ok: false, error: t("This paper is unavailable.") };
  }
  if (paper.status === "FINALIZED") {
    return {
      ok: false,
      error: t("This paper is finalised. Create a new paper to make changes."),
    };
  }

  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };

  if (paper.paperType !== "MIXED") {
    return { ok: false, error: t("That paper does not use sections.") };
  }
  const klass = await db.class.findUnique({
    where: { id: paper.classId },
    select: { level: true },
  });
  if (!isPrimaryLevel(klass?.level)) {
    return {
      ok: false,
      error: t("Primary papers can only be built for classes 1 to 5."),
    };
  }

  return {
    ok: true,
    tenant,
    paper: {
      id: paper.id,
      classId: paper.classId,
      subjectId: paper.subjectId,
      paperType: paper.paperType,
      level: klass?.level ?? 0,
    },
  };
}

export type SaveGroupSectionInput = {
  paperId: string;
  /** The section being replaced; its row is not reused for the new one. */
  replaceQuestionId?: string | null;
  groupKind: string;
  items: GroupItem[];
  perItemMarks?: number | null;
  choose?: number | null;
  instruction?: string | null;
  layout?: GroupLayout | null;
};

export type SaveGroupSectionResult =
  | {
      ok: true;
      questionId: string;
      snapshot: PaperQuestionSnapshot;
      marks: number;
    }
  | { ok: false; error: string };

/**
 * Saves one section as a GROUP question and returns the snapshot the builder
 * puts into the paper. A section identical to one already saved is reused
 * instead of creating another row.
 */
export async function saveGroupSection(
  input: SaveGroupSectionInput,
): Promise<SaveGroupSectionResult> {
  const t = await getT();
  const opened = await openPrimaryPaper(input.paperId);
  if (!opened.ok) return opened;
  const { tenant, paper } = opened;

  // A new section must be mapped to the paper's class and subject. Replacing an
  // existing section still works after its type was disabled or remapped, and a
  // key that never reached the registry falls back to its built-in definition.
  const offered = await sectionTypeForTarget(
    input.groupKind,
    paper.level,
    paper.subjectId,
  );
  const registered =
    (await loadSectionTypes()).find(
      (entry) => entry.key === input.groupKind || entry.id === input.groupKind,
    ) ?? null;
  const def =
    offered ??
    (registered
      ? input.replaceQuestionId
        ? registered
        : null
      : groupKindDef(input.groupKind));
  if (!def) return { ok: false, error: t("That section type is not available.") };

  const payload = parseQuestionPayload({
    groupKind: def.key,
    items: input.items,
    perItemMarks: input.perItemMarks ?? def.perItemMarks,
    choose: input.choose ?? null,
    instruction: input.instruction ?? undefined,
    layout: isGroupLayout(input.layout) ? input.layout : undefined,
    shape: def.shape,
    label: def.label,
    labelBn: def.labelBn,
    defaultInstruction: def.instruction,
    defaultInstructionBn: def.instructionBn,
  });
  if (!payload || !("groupKind" in payload)) {
    return { ok: false, error: t("Those items could not be read.") };
  }

  const link = await resolveClassSubject(paper.classId, paper.subjectId);
  if (!link || !link.isActive) {
    return {
      ok: false,
      error: t("That class and subject pairing is not available."),
    };
  }

  const chapterIds = payload.items.flatMap((item) =>
    item.chapterId ? [item.chapterId] : [],
  );
  if (!(await chaptersBelongTo(chapterIds, link.id))) {
    return {
      ok: false,
      error: t("One of the chosen chapters does not belong to the chosen subject."),
    };
  }

  const marks = clampItemMarks(sectionMarks(payload));
  const fingerprint = buildFingerprint("GROUP", payload);
  const searchText = buildSearchText("GROUP", payload);
  const serialized = JSON.stringify(payload);

  const existing = fingerprint
    ? await db.question.findFirst({
        where: {
          institutionId: tenant.institution.id,
          classSubjectId: link.id,
          type: "GROUP",
          groupKind: payload.groupKind,
          fingerprint,
          deletedAt: null,
          id: { not: input.replaceQuestionId ?? undefined },
          paperItems: { none: { paperId: paper.id } },
        },
        orderBy: { updatedAt: "desc" },
        select: { ...snapshotSelect, payload: true },
      })
    : null;

  // Only an identical section is reused; a same-prompt section with other
  // answers or marks is a different section and gets its own row.
  if (existing && JSON.stringify(parseQuestionPayload(existing.payload)) === serialized) {
    const snapshot = buildQuestionSnapshot(existing);
    if (snapshot) {
      return { ok: true, questionId: existing.id, snapshot, marks };
    }
  }

  const created = await db.question.create({
    data: {
      institutionId: tenant.institution.id,
      classId: link.classId,
      subjectId: link.subjectId,
      classSubjectId: link.id,
      type: "GROUP",
      status: "DRAFT",
      language: "BN",
      marks,
      payload: payload as unknown as Prisma.InputJsonValue,
      groupKind: payload.groupKind,
      searchText,
      fingerprint,
      source: "Paper builder",
      createdById: tenant.user.id,
      unlisted: true,
    },
    select: snapshotSelect,
  });

  const snapshot = buildQuestionSnapshot(created);
  if (!snapshot) {
    return { ok: false, error: t("That section could not be saved.") };
  }

  await recordAudit({
    action: "question.group_saved",
    entityType: "Question",
    entityId: created.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      paperId: paper.id,
      groupKind: payload.groupKind,
      items: payload.items.length,
      marks,
    },
  });

  revalidatePath(`/papers/${paper.id}/edit`);
  return { ok: true, questionId: created.id, snapshot, marks };
}

export type GenerateGroupItemsInput = {
  paperId: string;
  groupKind: string;
  count: number;
  avoid?: string[];
};

export type GenerateGroupItemsResult =
  | { ok: true; items: GroupItem[] }
  | { ok: false; error: string };

/**
 * AI candidates for one section. Nothing is saved here: the picker holds the
 * items until the teacher applies them, and only applied items cost a question.
 */
export async function generateGroupItems(
  input: GenerateGroupItemsInput,
): Promise<GenerateGroupItemsResult> {
  const t = await getT();
  const opened = await openPrimaryPaper(input.paperId);
  if (!opened.ok) return opened;
  const { tenant, paper } = opened;

  const denial = await generationDenial(tenant, "curriculum");
  if (denial) return { ok: false, error: t.text(denial) };

  const def = await sectionTypeForTarget(
    input.groupKind,
    paper.level,
    paper.subjectId,
  );
  if (!def) return { ok: false, error: t("That section type is not available.") };

  const count = Math.min(Math.max(Math.round(input.count) || 1, 1), 30);
  const details = await db.paper.findFirst({
    where: { id: paper.id },
    select: {
      class: { select: { name: true, nameBn: true } },
      subject: { select: { name: true, nameBn: true } },
    },
  });
  if (!details) return { ok: false, error: t("This paper is unavailable.") };

  const run = await consumeQuota(tenant.institution.id, QUOTA.generationRun, 1);
  if (!run.ok) return { ok: false, error: t.text(run.error) };
  const questions = await consumeQuota(
    tenant.institution.id,
    QUOTA.generationCurriculum,
    count,
  );
  if (!questions.ok) {
    await releaseQuota(tenant.institution.id, QUOTA.generationRun, 1);
    return { ok: false, error: t.text(questions.error) };
  }

  let result: Awaited<ReturnType<typeof callGroupGeneration>>;
  try {
    result = await callGroupGeneration({
      groupKind: def.key,
      className: details.class.name,
      classNameBn: details.class.nameBn,
      subjectName: details.subject.name,
      subjectNameBn: details.subject.nameBn,
      count,
      language: "BN",
      avoid: input.avoid ?? [],
    });
  } catch {
    await releaseQuota(tenant.institution.id, QUOTA.generationRun, 1);
    await releaseQuota(tenant.institution.id, QUOTA.generationCurriculum, count);
    return { ok: false, error: t("The AI could not be reached. Try again.") };
  }

  if (!result.ok) {
    await releaseQuota(tenant.institution.id, QUOTA.generationRun, 1);
    await releaseQuota(tenant.institution.id, QUOTA.generationCurriculum, count);
    return { ok: false, error: t.text(result.error) };
  }

  if (result.items.length < count) {
    await releaseQuota(
      tenant.institution.id,
      QUOTA.generationCurriculum,
      count - result.items.length,
    );
  }

  await recordAudit({
    action: "question.generated",
    entityType: "Paper",
    entityId: paper.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      surface: "paper-builder",
      groupKind: def.key,
      asked: count,
      items: result.items.length,
    },
  });

  return { ok: true, items: result.items };
}
