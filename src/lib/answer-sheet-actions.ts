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
import { hasAnswerSheetAccess } from "@/lib/result-card-access";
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

function stripHtmlTags(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function extractQuestionParts(payload: unknown): {
  stemText: string;
  subQuestions: Array<{ label: string; question: string }>;
} {
  if (!payload || typeof payload !== "object") {
    return { stemText: "", subQuestions: [] };
  }
  const p = payload as Record<string, unknown>;
  const stemLines: string[] = [];

  const stem =
    stripHtmlTags(p.stem) ||
    stripHtmlTags(p.prompt) ||
    stripHtmlTags(p.question) ||
    stripHtmlTags(p.title);
  if (stem) stemLines.push(stem);

  const options = Array.isArray(p.options) ? p.options : null;
  if (options && options.length > 0) {
    const optLabels = ["ক", "খ", "গ", "ঘ"];
    const formattedOpts = options
      .map((o, idx) => {
        if (typeof o === "string") return `(${optLabels[idx] ?? idx + 1}) ${stripHtmlTags(o)}`;
        if (o && typeof o === "object") {
          const obj = o as Record<string, unknown>;
          const txt = stripHtmlTags(obj.text) || stripHtmlTags(obj.label);
          return txt ? `(${optLabels[idx] ?? idx + 1}) ${txt}` : "";
        }
        return "";
      })
      .filter(Boolean);
    if (formattedOpts.length > 0) {
      stemLines.push(formattedOpts.join("  "));
    }
  }

  const subQuestionsRaw = Array.isArray(p.parts)
    ? p.parts
    : Array.isArray(p.subQuestions)
      ? p.subQuestions
      : null;

  const subQuestions: Array<{ label: string; question: string }> = [];
  if (subQuestionsRaw) {
    const labels = ["ক", "খ", "গ", "ঘ", "ঙ"];
    subQuestionsRaw.forEach((sub, idx) => {
      if (!sub || typeof sub !== "object") return;
      const s = sub as Record<string, unknown>;
      const lbl =
        typeof s.label === "string" && s.label.trim()
          ? s.label.trim()
          : labels[idx] ?? String(idx + 1);
      const txt =
        stripHtmlTags(s.text) ||
        stripHtmlTags(s.question) ||
        stripHtmlTags(s.prompt);
      if (txt) subQuestions.push({ label: lbl, question: txt });
    });
  }

  return {
    stemText: stemLines.join("\n").trim(),
    subQuestions,
  };
}

function enrichAnswerSheetWithQuestions(
  data: AnswerSheetData,
  questions: Array<{
    index: number;
    stemText: string;
    subQuestions: Array<{ label: string; question: string }>;
  }>,
): AnswerSheetData {
  const byNumber = new Map(questions.map((q) => [String(q.index), q]));
  return {
    ...data,
    items: data.items.map((item, idx) => {
      const q = byNumber.get(String(item.number).trim()) ?? questions[idx];
      if (!q) return item;
      const subAnswers = item.subAnswers?.map((sub, subIdx) => {
        const cleanLabel = sub.label.replace(/[().\s]/g, "");
        const matchedSub =
          q.subQuestions.find(
            (sq) => sq.label.replace(/[().\s]/g, "") === cleanLabel,
          ) ?? q.subQuestions[subIdx];
        return {
          ...sub,
          question: matchedSub?.question || sub.question,
        };
      });
      return {
        ...item,
        questionText: q.stemText || item.questionText,
        subAnswers,
      };
    }),
  };
}

export async function generatePaperAnswerSheet(input: {
  paperId: string;
  force?: boolean;
}): Promise<AnswerSheetActionResult> {
  const tenant = await requireTenant();
  if (!(await hasAnswerSheetAccess(tenant.institution.id))) {
    return {
      ok: false,
      error: "Your current plan does not include the Answer Sheet Generator.",
    };
  }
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
      class: { select: { name: true, nameBn: true, level: true } },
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

  const sectionMap = new Map(paper.sections.map((s) => [s.id, s.title]));
  const questions = paper.items
    .map((item, idx) => {
      const snap = parsePaperSnapshot(item.snapshot);
      const payload = snap?.payload ?? parseQuestionPayload(item.question?.payload);
      if (!payload) return null;
      const extracted = extractQuestionParts(payload);
      return {
        index: idx + 1,
        section: item.sectionId ? sectionMap.get(item.sectionId) : undefined,
        type: snap?.type ?? item.question?.type ?? "CQ",
        marks: item.marks ?? snap?.marks ?? item.question?.marks ?? null,
        payload,
        stemText: extracted.stemText,
        subQuestions: extracted.subQuestions,
      };
    })
    .filter((q): q is NonNullable<typeof q> => Boolean(q));

  if (
    !input.force &&
    paper.answerSheet &&
    paper.answerSheetSourceUpdatedAt &&
    paper.answerSheetSourceUpdatedAt.getTime() >= paper.updatedAt.getTime()
  ) {
    const cached = parseAnswerSheetData(paper.answerSheet);
    if (cached) {
      return {
        ok: true,
        data: enrichAnswerSheetWithQuestions(cached, questions),
        cached: true,
      };
    }
  }

  if (questions.length === 0) {
    return {
      ok: false,
      error: "This paper has no questions yet. Add questions first.",
    };
  }

  const generated = await generateAnswerSheetFromPaperQuestions({
    title: paper.title,
    className: paper.class.name,
    classLevel: paper.class.level,
    subjectName: paper.subject.name,
    totalMarks: paper.totalMarks,
    questions,
  });

  if (!generated.ok) return generated;

  const finalData = enrichAnswerSheetWithQuestions(generated.data, questions);

  await db.paper.update({
    where: { id: paper.id },
    data: {
      answerSheet: finalData as unknown as Prisma.InputJsonValue,
      answerSheetSourceUpdatedAt: paper.updatedAt,
      updatedAt: paper.updatedAt,
    },
  });

  return { ok: true, data: finalData, cached: false };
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
  if (!(await hasAnswerSheetAccess(tenant.institution.id))) {
    return {
      ok: false,
      error: "Your current plan does not include the Answer Sheet Generator.",
    };
  }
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
