"use server";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  generateAnswerSheetFromFiles,
  generateAnswerSheetFromPaperQuestions,
  parseAnswerSheetData,
  type AnswerSheetData,
} from "@/lib/ai/answer-sheet";
import { canAccessPaper, resolvePaperScope } from "@/lib/paper-access";
import { parsePaperSnapshot } from "@/lib/paper-types";
import { PERMISSIONS } from "@/lib/permissions";
import { parseQuestionPayload } from "@/lib/questions";
import { can, requireTenant, tenantViewer } from "@/lib/tenant";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "application/pdf",
]);

export type AnswerSheetActionResult =
  | { ok: true; data: AnswerSheetData; cached?: boolean }
  | { ok: false; error: string };

export async function generatePaperAnswerSheet(input: {
  paperId: string;
  force?: boolean;
}): Promise<AnswerSheetActionResult> {
  const tenant = await requireTenant();
  const viewer = tenantViewer(tenant);
  const scope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperView,
  );
  if (!scope) {
    return { ok: false, error: "You do not have permission to view papers." };
  }

  const paper = await db.paper.findFirst({
    where: {
      id: input.paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    include: {
      class: { select: { name: true, nameBn: true } },
      subject: { select: { name: true, nameBn: true } },
      exam: { select: { name: true, academicYear: true } },
      sections: { select: { id: true, title: true } },
      items: {
        orderBy: { position: "asc" },
        include: {
          question: {
            select: {
              id: true,
              type: true,
              language: true,
              marks: true,
              payload: true,
            },
          },
        },
      },
    },
  });

  if (!paper) {
    return { ok: false, error: "Question paper not found." };
  }

  if (
    !canAccessPaper(viewer, scope, {
      institutionId: paper.institutionId,
      createdById: paper.createdById,
      classId: paper.classId,
      subjectId: paper.subjectId,
    })
  ) {
    return { ok: false, error: "You do not have access to this paper." };
  }

  if (
    !input.force &&
    paper.answerSheet &&
    paper.answerSheetSourceUpdatedAt &&
    paper.answerSheetSourceUpdatedAt.getTime() >= paper.updatedAt.getTime()
  ) {
    const cached = parseAnswerSheetData(paper.answerSheet);
    if (cached) {
      return { ok: true, data: cached, cached: true };
    }
  }

  const sectionMap = new Map(paper.sections.map((s) => [s.id, s.title]));
  const questions = paper.items
    .map((item, idx) => {
      const snap = parsePaperSnapshot(item.snapshot);
      const payload = snap?.payload ?? parseQuestionPayload(item.question?.payload);
      if (!payload) return null;
      return {
        index: idx + 1,
        section: item.sectionId ? sectionMap.get(item.sectionId) : undefined,
        type: snap?.type ?? item.question?.type ?? "CQ",
        marks: item.marks ?? snap?.marks ?? item.question?.marks ?? null,
        payload,
      };
    })
    .filter((q): q is NonNullable<typeof q> => Boolean(q));

  if (questions.length === 0) {
    return {
      ok: false,
      error: "This paper has no questions yet. Add questions first.",
    };
  }

  const generated = await generateAnswerSheetFromPaperQuestions({
    title: paper.title,
    className: paper.class.name,
    subjectName: paper.subject.name,
    totalMarks: paper.totalMarks,
    questions,
  });

  if (!generated.ok) return generated;

  await db.paper.update({
    where: { id: paper.id },
    data: {
      answerSheet: generated.data as unknown as Prisma.InputJsonValue,
      answerSheetSourceUpdatedAt: paper.updatedAt,
      updatedAt: paper.updatedAt,
    },
  });

  return { ok: true, data: generated.data, cached: false };
}

export async function savePaperAnswerSheet(input: {
  paperId: string;
  data: AnswerSheetData;
}): Promise<AnswerSheetActionResult> {
  const tenant = await requireTenant();
  const viewer = tenantViewer(tenant);
  const scope =
    resolvePaperScope(
      viewer,
      tenant.membership?.permissions,
      PERMISSIONS.paperUpdate,
    ) ??
    resolvePaperScope(
      viewer,
      tenant.membership?.permissions,
      PERMISSIONS.paperView,
    );
  if (!scope) {
    return { ok: false, error: "You do not have permission to edit answer sheets." };
  }

  const paper = await db.paper.findFirst({
    where: {
      id: input.paperId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      institutionId: true,
      createdById: true,
      classId: true,
      subjectId: true,
      updatedAt: true,
    },
  });
  if (!paper) {
    return { ok: false, error: "Question paper not found." };
  }

  if (!canAccessPaper(viewer, scope, paper)) {
    return { ok: false, error: "You do not have access to this paper." };
  }

  const parsed = parseAnswerSheetData(input.data);
  if (!parsed) {
    return { ok: false, error: "Invalid answer sheet data." };
  }

  await db.paper.update({
    where: { id: paper.id },
    data: {
      answerSheet: parsed as unknown as Prisma.InputJsonValue,
      answerSheetSourceUpdatedAt: paper.updatedAt,
      updatedAt: paper.updatedAt,
    },
  });

  return { ok: true, data: parsed, cached: true };
}

export async function generateUploadedAnswerSheet(
  formData: FormData,
): Promise<AnswerSheetActionResult> {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.paperView) &&
    !can(tenant, PERMISSIONS.paperCreate) &&
    !can(tenant, PERMISSIONS.questionCreate)
  ) {
    return { ok: false, error: "Permission denied." };
  }

  const title = String(formData.get("title") ?? "").trim() || undefined;
  const rawFiles = formData.getAll("files");
  const files: Array<{ bytes: Uint8Array; mimeType: string; fileName: string }> = [];

  for (const entry of rawFiles) {
    if (!(entry instanceof File) || entry.size === 0) continue;
    if (entry.size > MAX_UPLOAD_BYTES) {
      return { ok: false, error: `${entry.name} exceeds the 10 MB limit.` };
    }
    const mimeType = entry.type.toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return {
        ok: false,
        error: `Unsupported file type (${entry.name}). Upload PNG, JPEG, WebP, or PDF.`,
      };
    }
    const buf = new Uint8Array(await entry.arrayBuffer());
    files.push({ bytes: buf, mimeType, fileName: entry.name });
  }

  if (files.length === 0) {
    return { ok: false, error: "Please upload at least one image or PDF." };
  }

  return generateAnswerSheetFromFiles({ title, files });
}
