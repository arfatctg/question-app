"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS, type PermissionKey } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  formText as text,
  resolveQuestionTaxonomy,
  resolveQuestionType,
  syncQuestionMedia,
} from "@/lib/question-form";
import {
  buildGlobalQuestionWhere,
  readGlobalQuestionFilters,
} from "@/lib/question-bank-query";
import {
  readDraftFromForm,
  type MediaUploadResult,
  validateQuestionDraft,
} from "@/lib/questions";
import { canMaster } from "@/lib/session";
import { storeUpload } from "@/lib/storage";

async function requireQuestionAccess(permission: PermissionKey) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master/questions");
  if (!canMaster(session, permission)) redirect("/master?denied=1");
  return session;
}

export async function saveGlobalQuestion(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const questionId = text(formData, "questionId");
  const session = await requireQuestionAccess(
    questionId ? PERMISSIONS.questionUpdate : PERMISSIONS.questionCreate,
  );

  const taxonomy = await resolveQuestionTaxonomy(formData);
  if (!taxonomy.ok) return { error: t.text(taxonomy.error) };

  const draft = readDraftFromForm(formData);
  const questionType = await resolveQuestionType(
    formData,
    taxonomy.data.classId,
    taxonomy.data.subjectId,
    draft.type,
  );
  if (!questionType.ok) return { error: t.text(questionType.error) };
  draft.type = questionType.type;

  const validation = validateQuestionDraft(draft);
  if (!validation.ok) return { error: t.text(validation.error) };

  const fingerprint = buildFingerprint(draft.type, validation.payload);

  const duplicate = fingerprint
    ? await db.question.findFirst({
        where: {
          institutionId: null,
          deletedAt: null,
          classSubjectId: taxonomy.data.classSubjectId,
          type: draft.type,
          fingerprint,
          ...(questionId ? { id: { not: questionId } } : {}),
        },
        select: { id: true },
      })
    : null;

  if (duplicate) {
    return {
      error: t("This question already exists in this subject bank."),
      duplicateId: duplicate.id,
    };
  }

  if (questionId) {
    const existing = await db.question.findFirst({
      where: { id: questionId, institutionId: null, deletedAt: null },
      select: { id: true },
    });
    if (!existing) return { error: t("That question could not be found.") };

    await db.question.update({
      where: { id: questionId },
      data: {
        ...taxonomy.data,
        type: draft.type,
        questionTypeKey: questionType.questionTypeKey,
        language: draft.language,
        marks: validation.marks,
        payload: validation.payload,
        searchText: validation.searchText,
        fingerprint,
        source: draft.source || null,
        version: { increment: 1 },
      },
    });
    await syncQuestionMedia(questionId, formData, null);

    await recordAudit({
      action: "question.updated",
      entityType: "Question",
      entityId: questionId,
      actorId: session.user.id,
      metadata: { type: draft.type },
    });

    revalidatePath("/master", "layout");
    redirect(`/master/questions?updated=1`);
  }

  const question = await db.question.create({
    data: {
      institutionId: null,
      ...taxonomy.data,
      type: draft.type,
      questionTypeKey: questionType.questionTypeKey,
      language: draft.language,
      marks: validation.marks,
      payload: validation.payload,
      searchText: validation.searchText,
      fingerprint,
      source: draft.source || null,
      createdById: session.user.id,
    },
    select: { id: true },
  });
  await syncQuestionMedia(question.id, formData, null);

  await recordAudit({
    action: "question.created",
    entityType: "Question",
    entityId: question.id,
    actorId: session.user.id,
    metadata: { type: draft.type },
  });

  revalidatePath("/master", "layout");
  redirect(`/master/questions?created=1`);
}

export async function setGlobalQuestionStatus(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireQuestionAccess(PERMISSIONS.questionPublish);
  const questionId = text(formData, "questionId");
  const status = text(formData, "status");

  if (!questionId) return { error: t("Question is missing.") };
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status)) {
    return { error: t("Unknown status.") };
  }

  const question = await db.question.findFirst({
    where: { id: questionId, institutionId: null, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!question) return { error: t("That question could not be found.") };
  if (question.status === status) {
    return { success: t("The question is already in that state.") };
  }

  await db.question.update({
    where: { id: question.id },
    data: { status: status as "DRAFT" | "PUBLISHED" | "ARCHIVED" },
  });

  await recordAudit({
    action: "question.status_changed",
    entityType: "Question",
    entityId: question.id,
    actorId: session.user.id,
    metadata: { from: question.status, to: status },
  });

  revalidatePath("/master", "layout");
  return {
    success:
      status === "PUBLISHED"
        ? t("Question published to every institution.")
        : status === "ARCHIVED"
          ? t("Question archived.")
          : t("Question moved back to draft."),
  };
}

export async function deleteGlobalQuestion(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireQuestionAccess(PERMISSIONS.questionDelete);
  const questionId = text(formData, "questionId");
  if (!questionId) return { error: t("Question is missing.") };

  const question = await db.question.findFirst({
    where: { id: questionId, institutionId: null, deletedAt: null },
    select: { id: true, type: true },
  });
  if (!question) return { error: t("That question could not be found.") };

  await db.question.update({
    where: { id: question.id },
    data: { deletedAt: new Date(), status: "ARCHIVED" },
  });

  await recordAudit({
    action: "question.deleted",
    entityType: "Question",
    entityId: question.id,
    actorId: session.user.id,
    metadata: { type: question.type },
  });

  revalidatePath("/master", "layout");
  return { success: t("Question deleted from the global bank.") };
}

const MAX_BULK_PUBLISH = 500;
const MAX_SELECT_ALL = 1000;
const UNPUBLISHED = { institutionId: null, deletedAt: null, status: "DRAFT" } as const;

export async function publishGlobalQuestions(questionIds: string[]) {
  const t = await getT();
  const session = await requireQuestionAccess(PERMISSIONS.questionPublish);
  const ids = Array.from(
    new Set(
      questionIds.filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      ),
    ),
  ).slice(0, MAX_BULK_PUBLISH);
  if (ids.length === 0) return { error: t("Select at least one draft question.") };

  const result = await db.question.updateMany({
    where: { ...UNPUBLISHED, id: { in: ids } },
    data: { status: "PUBLISHED" },
  });

  if (result.count === 0) {
    return { error: t("None of the selected questions are still drafts.") };
  }

  await recordAudit({
    action: "question.bulk_published",
    entityType: "Question",
    actorId: session.user.id,
    metadata: { requested: ids.length, published: result.count },
  });

  revalidatePath("/master", "layout");
  return {
    success: t.plural(result.count, {
      one: "Published {count} question to every institution.",
      other: "Published {count} questions to every institution.",
    }),
  };
}

export async function publishAllGlobalDrafts() {
  const t = await getT();
  const session = await requireQuestionAccess(PERMISSIONS.questionPublish);

  const result = await db.question.updateMany({
    where: UNPUBLISHED,
    data: { status: "PUBLISHED" },
  });

  if (result.count === 0) return { error: t("There are no draft questions left.") };

  await recordAudit({
    action: "question.drafts_published_all",
    entityType: "Question",
    actorId: session.user.id,
    metadata: { published: result.count },
  });

  revalidatePath("/master", "layout");
  return {
    success: t.plural(result.count, {
      one: "Published every draft: {count} question.",
      other: "Published every draft: {count} questions.",
    }),
  };
}

/** Draft ids behind the current filters, for "select all matching". */
export async function listGlobalQuestionIds(
  filters: Record<string, string | undefined>,
) {
  await requireQuestionAccess(PERMISSIONS.questionView);
  const where = await buildGlobalQuestionWhere(readGlobalQuestionFilters(filters));
  const rows = await db.question.findMany({
    where: { ...where, status: "DRAFT" },
    orderBy: { updatedAt: "desc" },
    take: MAX_SELECT_ALL,
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

export async function uploadQuestionMedia(
  formData: FormData,
): Promise<MediaUploadResult> {
  const t = await getT();
  const session = await auth();
  const allowed =
    canMaster(session, PERMISSIONS.questionCreate) ||
    canMaster(session, PERMISSIONS.questionUpdate) ||
    canMaster(session, PERMISSIONS.questionImport);
  if (!session?.user?.id || !allowed) {
    return { ok: false, error: t("You do not have permission to upload media.") };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: t("Choose an image to upload.") };
  }

  const stored = await storeUpload(file, "questions");
  if (!stored.ok) return { ...stored, error: t.text(stored.error) };

  const asset = await db.mediaAsset.create({
    data: {
      institutionId: null,
      uploadedById: session.user.id,
      key: stored.file.key,
      url: stored.file.url,
      mimeType: stored.file.mimeType,
      size: stored.file.size,
      checksum: stored.file.checksum,
    },
    select: { id: true, url: true, mimeType: true, size: true },
  });

  return { ok: true, media: asset };
}

/** Review editors pass a File straight from the insert-image button. */
export async function uploadMasterReviewImage(
  file: File,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const data = new FormData();
  data.append("file", file);
  const result = await uploadQuestionMedia(data);
  return result.ok
    ? { ok: true, url: result.media.url }
    : { ok: false, error: result.error };
}
