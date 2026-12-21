import {
  callProvider,
  loadAiConfig,
  type ProviderAttachment,
} from "@/lib/ai/provider";

export type AnswerSheetSubItem = {
  label: string;
  answer: string;
  marks?: number | null;
};

export type AnswerSheetItem = {
  number: string;
  section?: string;
  questionSummary: string;
  questionType?: string;
  marks?: number | null;
  answer: string;
  subAnswers?: AnswerSheetSubItem[];
  explanation?: string;
};

export type AnswerSheetData = {
  title: string;
  subtitle?: string;
  language: "BN" | "EN" | "MIXED";
  totalMarks?: number | null;
  items: AnswerSheetItem[];
  generatedAt: string;
};

function extractJsonObject(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Strip embedded base64 data URLs from payloads so prompts stay compact. */
function compactPayload(value: unknown): unknown {
  if (typeof value === "string") {
    if (value.startsWith("data:image/") && value.length > 200) {
      return "[image]";
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(compactPayload);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "imageUrl" && typeof v === "string" && v.startsWith("data:")) {
        continue;
      }
      out[k] = compactPayload(v);
    }
    return out;
  }
  return value;
}

export function parseAnswerSheetData(raw: unknown): AnswerSheetData | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.items)) return null;

  const items: AnswerSheetItem[] = [];
  for (let i = 0; i < obj.items.length; i++) {
    const row = obj.items[i];
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const subRaw = Array.isArray(r.subAnswers) ? r.subAnswers : [];
    const subAnswers: AnswerSheetSubItem[] = subRaw
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
      .map((s) => ({
        label: String(s.label ?? "").trim(),
        answer: String(s.answer ?? "").trim(),
        marks:
          typeof s.marks === "number" && Number.isFinite(s.marks)
            ? s.marks
            : null,
      }))
      .filter((s) => s.label || s.answer);

    items.push({
      number: String(r.number ?? i + 1).trim() || String(i + 1),
      section: typeof r.section === "string" && r.section.trim() ? r.section.trim() : undefined,
      questionSummary: String(r.questionSummary ?? "").trim(),
      questionType:
        typeof r.questionType === "string" && r.questionType.trim()
          ? r.questionType.trim()
          : undefined,
      marks:
        typeof r.marks === "number" && Number.isFinite(r.marks) ? r.marks : null,
      answer: String(r.answer ?? "").trim(),
      subAnswers: subAnswers.length > 0 ? subAnswers : undefined,
      explanation:
        typeof r.explanation === "string" && r.explanation.trim()
          ? r.explanation.trim()
          : undefined,
    });
  }

  const lang =
    obj.language === "BN" || obj.language === "EN" || obj.language === "MIXED"
      ? obj.language
      : "MIXED";

  return {
    title: String(obj.title ?? "Answer Sheet").trim() || "Answer Sheet",
    subtitle:
      typeof obj.subtitle === "string" && obj.subtitle.trim()
        ? obj.subtitle.trim()
        : undefined,
    language: lang,
    totalMarks:
      typeof obj.totalMarks === "number" && Number.isFinite(obj.totalMarks)
        ? obj.totalMarks
        : null,
    items,
    generatedAt:
      typeof obj.generatedAt === "string" && obj.generatedAt.trim()
        ? obj.generatedAt
        : new Date().toISOString(),
  };
}

const SCHEMA_INSTRUCTIONS = `Return ONLY valid JSON matching this exact schema:
{
  "title": "Answer Sheet title",
  "subtitle": "Optional class / subject / exam subtitle",
  "language": "BN" | "EN" | "MIXED",
  "totalMarks": 100,
  "items": [
    {
      "number": "1",
      "section": "Optional section/part heading, e.g. Part A: MCQ or সৃজনশীল",
      "questionSummary": "Brief 1-line summary of the question",
      "questionType": "MCQ | CQ | Short | Long | Grammar | Math | Primary",
      "marks": 1,
      "answer": "Direct answer (for MCQ give the option letter + answer text, e.g. '(খ) ঢাকা'; for CQ give an overall summary or leave empty if subAnswers cover all parts; for written/math give the complete step-by-step solution/model answer)",
      "subAnswers": [
        { "label": "ক", "answer": "Complete model answer for part (ক)", "marks": 1 }
      ],
      "explanation": "Optional brief reasoning or formula note"
    }
  ]
}

Rules:
- Match the language of each question (Bengali questions MUST be answered in Bengali; English questions MUST be answered in English).
- For MCQ questions, state both the correct option letter (e.g. A/B/C/D or ক/খ/গ/ঘ) and the option text, plus a concise explanation if helpful.
- For Creative Questions (CQ / সৃজনশীল) or multi-part questions, populate "subAnswers" with every sub-question (ক, খ, গ, ঘ or a, b, c, d) and write clear, board-standard model answers appropriate to the marks.
- For Math / Science / Accounting problems, show clear step-by-step working and the final answer.
- For Grammar / Fill-in-the-blanks / Matching / Table questions, provide the complete solved answers clearly.
- Preserve the exact question numbering and order.`;

export async function generateAnswerSheetFromPaperQuestions(input: {
  title: string;
  className?: string;
  subjectName?: string;
  totalMarks?: number | null;
  language?: "BN" | "EN" | "MIXED";
  questions: Array<{
    index: number;
    section?: string;
    type: string;
    marks: number | null;
    payload: unknown;
  }>;
}): Promise<
  | { ok: true; data: AnswerSheetData }
  | { ok: false; error: string }
> {
  if (input.questions.length === 0) {
    return { ok: false, error: "This paper has no questions yet." };
  }

  const ai = await loadAiConfig();
  if (!ai.ok) return { ok: false, error: ai.error };

  const serializedQuestions = input.questions.map((q) => ({
    number: q.index,
    section: q.section ?? undefined,
    type: q.type,
    marks: q.marks,
    content: compactPayload(q.payload),
  }));

  const prompt = `You are an expert Bangladeshi school/college teacher preparing an official Answer Sheet (উত্তরপত্র / Model Answer Key) for a question paper.

Paper Metadata:
- Title: ${input.title}
${input.className ? `- Class: ${input.className}` : ""}
${input.subjectName ? `- Subject: ${input.subjectName}` : ""}
${input.totalMarks != null ? `- Total Marks: ${input.totalMarks}` : ""}

Questions JSON:
${JSON.stringify(serializedQuestions)}

${SCHEMA_INSTRUCTIONS}`;

  const response = await callProvider(ai.config, {
    prompt,
    jsonMode: true,
    maxTokens: 16_000,
  });
  if (!response.ok) return { ok: false, error: response.error };

  const rawParsed = extractJsonObject(response.text);
  const parsed = parseAnswerSheetData(rawParsed);
  if (!parsed || parsed.items.length === 0) {
    return { ok: false, error: "AI returned an invalid or empty answer sheet. Please try again." };
  }

  return {
    ok: true,
    data: {
      ...parsed,
      title: parsed.title || input.title,
      subtitle:
        parsed.subtitle ||
        [input.className, input.subjectName].filter(Boolean).join(" · ") ||
        undefined,
      language: input.language ?? parsed.language,
      totalMarks: input.totalMarks ?? parsed.totalMarks,
      generatedAt: new Date().toISOString(),
    },
  };
}

export async function generateAnswerSheetFromFiles(input: {
  title?: string;
  files: Array<{ bytes: Uint8Array; mimeType: string; fileName: string }>;
}): Promise<
  | { ok: true; data: AnswerSheetData }
  | { ok: false; error: string }
> {
  if (input.files.length === 0) {
    return { ok: false, error: "Please upload or capture at least one question paper page." };
  }

  const ai = await loadAiConfig();
  if (!ai.ok) return { ok: false, error: ai.error };

  const attachments: ProviderAttachment[] = input.files.map((f, i) => ({
    bytes: f.bytes,
    mimeType: f.mimeType,
    fileName: f.fileName || `paper-page-${i + 1}.jpg`,
  }));

  const isSinglePdf =
    attachments.length === 1 && attachments[0].mimeType === "application/pdf";

  const prompt = `You are an expert Bangladeshi school/college teacher reading a printed/handwritten question paper from the attached ${isSinglePdf ? "PDF" : "page images"} and preparing an official Answer Sheet (উত্তরপত্র / Model Answer Key).

${input.title ? `Preferred Title: ${input.title}` : "Detect the exam/paper title, class, subject, and total marks from the header if visible."}

Read every question across all pages in exact reading order and generate accurate, complete answers for every question and sub-question.

${SCHEMA_INSTRUCTIONS}`;

  const response = await callProvider(ai.config, {
    prompt,
    ...(isSinglePdf ? { attachment: attachments[0], pdfEngine: "native" as const } : { attachments }),
    jsonMode: true,
    maxTokens: 16_000,
  });
  if (!response.ok) return { ok: false, error: response.error };

  const rawParsed = extractJsonObject(response.text);
  const parsed = parseAnswerSheetData(rawParsed);
  if (!parsed || parsed.items.length === 0) {
    return { ok: false, error: "AI could not extract questions/answers from the uploaded paper. Please try clearer images." };
  }

  return {
    ok: true,
    data: {
      ...parsed,
      title: input.title?.trim() || parsed.title,
      generatedAt: new Date().toISOString(),
    },
  };
}
