"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS, type PermissionKey } from "@/lib/permissions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  formText as text,
  resolveQuestionTaxonomy,
  syncQuestionMedia,
} from "@/lib/question-form";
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
  const questionId = text(formData, "questionId");
  const session = await requireQuestionAccess(
    questionId ? PERMISSIONS.questionUpdate : PERMISSIONS.questionCreate,
  );

  const taxonomy = await resolveQuestionTaxonomy(formData);
  if (!taxonomy.ok) return { error: taxonomy.error };

  const draft = readDraftFromForm(formData);
  const validation = validateQuestionDraft(draft);
  if (!validation.ok) return { error: validation.error };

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
      error: "This question already exists in this subject bank.",
      duplicateId: duplicate.id,
    };
  }

  if (questionId) {
    const existing = await db.question.findFirst({
      where: { id: questionId, institutionId: null, deletedAt: null },
      select: { id: true },
    });
    if (!existing) return { error: "That question could not be found." };

    await db.question.update({
      where: { id: questionId },
      data: {
        ...taxonomy.data,
        type: draft.type,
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
  const session = await requireQuestionAccess(PERMISSIONS.questionPublish);
  const questionId = text(formData, "questionId");
  const status = text(formData, "status");

  if (!questionId) return { error: "Question is missing." };
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status)) {
    return { error: "Unknown status." };
  }

  const question = await db.question.findFirst({
    where: { id: questionId, institutionId: null, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!question) return { error: "That question could not be found." };
  if (question.status === status) {
    return { success: "The question is already in that state." };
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
        ? "Question published to every institution."
        : status === "ARCHIVED"
          ? "Question archived."
          : "Question moved back to draft.",
  };
}

export async function deleteGlobalQuestion(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireQuestionAccess(PERMISSIONS.questionDelete);
  const questionId = text(formData, "questionId");
  if (!questionId) return { error: "Question is missing." };

  const question = await db.question.findFirst({
    where: { id: questionId, institutionId: null, deletedAt: null },
    select: { id: true, type: true },
  });
  if (!question) return { error: "That question could not be found." };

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
  return { success: "Question deleted from the global bank." };
}

export async function uploadQuestionMedia(
  formData: FormData,
): Promise<MediaUploadResult> {
  const session = await auth();
  const allowed =
    canMaster(session, PERMISSIONS.questionCreate) ||
    canMaster(session, PERMISSIONS.questionUpdate);
  if (!session?.user?.id || !allowed) {
    return { ok: false, error: "You do not have permission to upload media." };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: "Choose an image to upload." };
  }

  const stored = await storeUpload(file, "questions");
  if (!stored.ok) return stored;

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
