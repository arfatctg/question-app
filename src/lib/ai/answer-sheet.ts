import {
  callProvider,
  loadAiConfig,
  readJson,
  type ProviderAttachment,
} from "@/lib/ai/provider";

export type AnswerSheetSubItem = {
  label: string;
  question?: string;
  answer: string;
  marks?: number | null;
};

export type AnswerSheetItem = {
  number: string;
  section?: string;
  questionSummary: string;
  questionText?: string;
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
  return readJson(raw);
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
        question:
          typeof s.question === "string" && s.question.trim()
            ? s.question.trim()
            : undefined,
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
      questionText:
        typeof r.questionText === "string" && r.questionText.trim()
          ? r.questionText.trim()
          : undefined,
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

function buildClassLevelGuidance(
  className?: string,
  classLevel?: number | null,
): string {
  const inferredLevel =
    classLevel ??
    (() => {
      const m = /\b(\d{1,2})\b/.exec(className ?? "");
      return m ? Number(m[1]) : null;
    })();

  if (inferredLevel != null && inferredLevel <= 5) {
    return `Class-Level Depth (Primary — ${className ?? `Class ${inferredLevel}`}):
- Write in very simple, child-friendly, easy-to-read language suitable for primary students.
- Keep sentences short and clear, with straightforward steps and no complex jargon.`;
  }
  if (inferredLevel != null && inferredLevel <= 8) {
    return `Class-Level Depth (Junior Secondary — ${className ?? `Class ${inferredLevel}`}):
- Use clear, easy-to-understand textbook language suitable for Classes 6–8.
- Keep answers moderately concise and approachable: (ক) 1 sentence, (খ) 2 short paragraphs (3–5 sentences total), (গ) and (ঘ) well-structured with clear steps/paragraphs but without overly dense SSC/HSC-level jargon.`;
  }
  if (inferredLevel != null && inferredLevel <= 10) {
    return `Class-Level Depth (Secondary / SSC — ${className ?? `Class ${inferredLevel}`}):
- Write in full, detailed, board-exam-standard depth matching Bangladeshi SSC NCTB guide books (পঞ্জেরী / লেকচার / নবদূত মানের).
- Do NOT over-summarize (গ) or (ঘ): include full formulas, every calculation step with units, and thorough multi-paragraph textbook + stem analysis.`;
  }
  if (inferredLevel != null && inferredLevel >= 11) {
    return `Class-Level Depth (Higher Secondary / HSC — ${className ?? `Class ${inferredLevel}`}):
- Write in comprehensive, analytical, HSC board-standard depth with complete derivations, equations, units, and critical evaluation.`;
  }
  return `Class-Level Depth:
- Match the vocabulary, rigor, and length to the class level indicated in the paper.`;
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
      "questionText": "Full readable stem/উদ্দীপক or main question text (for MCQ include options)",
      "questionType": "MCQ | CQ | Short | Long | Grammar | Math | Primary",
      "marks": 1,
      "answer": "Direct answer (for MCQ give the option letter + answer text, e.g. '(খ) ঢাকা'; for CQ give an overall summary or leave empty if subAnswers cover all parts; for written/math give the complete step-by-step solution/model answer)",
      "subAnswers": [
        { "label": "ক", "question": "The sub-question text for (ক)", "answer": "Complete model answer for part (ক)", "marks": 1 }
      ],
      "explanation": "Optional brief reasoning or formula note"
    }
  ]
}

Bangladesh NCTB Curriculum & Guide-Book Answer Standards:
- Match the language of each question (Bengali questions MUST be answered in Bengali; English questions MUST be answered in English).
- For MCQ questions, state both the correct option letter (e.g. A/B/C/D or ক/খ/গ/ঘ) and the option text, plus a concise explanation if helpful.
- For Creative Questions (CQ / সৃজনশীল — 10 marks) in "subAnswers":
  * (ক) জ্ঞানমূলক (1 mark): Direct, precise 1-sentence answer (no extra filler).
  * (খ) অনুধাবনমূলক (2 marks): Write in 2 clear paragraphs separated by \\n\\n — Paragraph 1: direct knowledge statement/definition; Paragraph 2: clear explanation of why/how based on the textbook.
  * (গ) প্রয়োগমূলক (3 marks):
    - If Mathematical/Numerical (Physics, Chemistry, Math, Accounting, etc.): Write a full step-by-step guide-book solution using clear lines: "দেওয়া আছে / Given:", "আমরা জানি / Formula:", "সমাধান / Calculation:" (show every substitution and intermediate step with units), and "উত্তর / Answer:". Never compress into a 1-line equation.
    - If Descriptive/Theoretical (Bangla, BGS, Religion, Biology, ICT, etc.): Write 3 structured paragraphs separated by \\n\\n — (1) direct core statement linking the stem (উদ্দীপক) to the textbook topic, (2) textbook concept/context explanation, (3) detailed application to the stem's scenario.
  * (ঘ) উচ্চতর দক্ষতামূলক (4 marks):
    - If Mathematical/Numerical/Analytical: Show "দেওয়া আছে / Given:", all required formulas, complete step-by-step calculations for every case/comparison, and a clear concluding verdict/decision.
    - If Descriptive/Analytical: Write 4 structured paragraphs separated by \\n\\n — (1) direct evaluative verdict/stance on the question's statement, (2) textbook-based theoretical analysis, (3) comparative analysis with the stem (উদ্দীপক), (4) well-reasoned conclusion.
- For Math / Science / Accounting problems outside CQ, show full step-by-step working and the final answer with units.
- For all mathematical formulas, fractions, powers, roots, and symbols, wrap expressions in $...$ and ALWAYS use LaTeX \\frac{numerator}{denominator} for fractions (e.g. $\\lambda = \\frac{v}{f} = \\frac{1500}{1200} = 1.25\\text{ m}$, $\\rho_b = \\frac{V_{in}}{V} \\times \\rho_w$) instead of plain slashes like a/b.
- For Grammar / Fill-in-the-blanks / Matching / Table questions, provide the complete solved answers clearly.
- Preserve the exact question numbering and order.`;

export async function generateAnswerSheetFromPaperQuestions(input: {
  title: string;
  className?: string;
  classLevel?: number | null;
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
  const aiConfig = ai.config;

  const serializedQuestions = input.questions.map((q) => ({
    number: q.index,
    section: q.section ?? undefined,
    type: q.type,
    marks: q.marks,
    content: compactPayload(q.payload),
  }));

  const classGuidance = buildClassLevelGuidance(
    input.className,
    input.classLevel,
  );

  type SerializedQ = (typeof serializedQuestions)[number];
  const batches: SerializedQ[][] = [];
  let currentBatch: SerializedQ[] = [];
  let currentWeight = 0;

  for (const q of serializedQuestions) {
    const weight = q.type === "MCQ" ? 1 : 4;
    if (currentBatch.length > 0 && currentWeight + weight > 12) {
      batches.push(currentBatch);
      currentBatch = [];
      currentWeight = 0;
    }
    currentBatch.push(q);
    currentWeight += weight;
  }
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  async function runBatch(batch: SerializedQ[]) {
    const expectedNums = batch.map((q) => String(q.number)).join(", ");
    const prompt = `You are an expert Bangladeshi school/college teacher preparing an official Answer Sheet (উত্তরপত্র / Model Answer Key) for a question paper.

Paper Metadata:
- Title: ${input.title}
${input.className ? `- Class: ${input.className}` : ""}
${input.subjectName ? `- Subject: ${input.subjectName}` : ""}
${input.totalMarks != null ? `- Total Marks: ${input.totalMarks}` : ""}

${classGuidance}

CRITICAL: You MUST generate a complete answer item in "items" for EVERY SINGLE question in this batch (question numbers: ${expectedNums}). Do NOT skip or omit any question.

Questions JSON:
${JSON.stringify(batch)}

${SCHEMA_INSTRUCTIONS}`;

    const response = await callProvider(aiConfig, {
      prompt,
      jsonMode: true,
      maxTokens: 16_000,
    });
    if (!response.ok) return { ok: false as const, error: response.error };
    const rawParsed = extractJsonObject(response.text);
    const parsed = parseAnswerSheetData(rawParsed);
    if (!parsed || parsed.items.length === 0) {
      return {
        ok: false as const,
        error: "Could not generate a valid answer sheet. Please try again.",
      };
    }
    return { ok: true as const, parsed };
  }

  const results = await Promise.all(batches.map((b) => runBatch(b)));
  const firstError = results.find((r) => !r.ok);
  if (firstError && results.every((r) => !r.ok)) {
    return { ok: false, error: firstError.error };
  }

  const itemMap = new Map<string, AnswerSheetItem>();
  let baseMeta: AnswerSheetData | null = null;
  for (const r of results) {
    if (!r.ok) continue;
    if (!baseMeta) baseMeta = r.parsed;
    for (const item of r.parsed.items) {
      const key = String(item.number).trim();
      if (!itemMap.has(key)) {
        itemMap.set(key, item);
      }
    }
  }

  // Retry any missing questions once so partial AI omissions are recovered.
  const missing = serializedQuestions.filter(
    (q) => !itemMap.has(String(q.number)),
  );
  if (missing.length > 0) {
    const retryBatches: SerializedQ[][] = [];
    for (let i = 0; i < missing.length; i += 3) {
      retryBatches.push(missing.slice(i, i + 3));
    }
    const retryResults = await Promise.all(retryBatches.map((b) => runBatch(b)));
    for (const r of retryResults) {
      if (!r.ok) continue;
      if (!baseMeta) baseMeta = r.parsed;
      for (const item of r.parsed.items) {
        const key = String(item.number).trim();
        if (!itemMap.has(key)) {
          itemMap.set(key, item);
        }
      }
    }
  }

  if (!baseMeta || itemMap.size === 0) {
    return { ok: false, error: "Could not generate a valid answer sheet. Please try again." };
  }

  const mergedItems = serializedQuestions
    .map((q) => itemMap.get(String(q.number)))
    .filter((item): item is AnswerSheetItem => Boolean(item));

  return {
    ok: true,
    data: {
      ...baseMeta,
      items: mergedItems,
      title: baseMeta.title || input.title,
      subtitle:
        baseMeta.subtitle ||
        [input.className, input.subjectName].filter(Boolean).join(" · ") ||
        undefined,
      language: input.language ?? baseMeta.language,
      totalMarks: input.totalMarks ?? baseMeta.totalMarks,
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
  const aiConfig = ai.config;

  const attachments: ProviderAttachment[] = input.files.map((f, i) => ({
    bytes: f.bytes,
    mimeType: f.mimeType,
    fileName: f.fileName || `paper-page-${i + 1}.jpg`,
  }));

  const isSinglePdf =
    attachments.length === 1 && attachments[0].mimeType === "application/pdf";

  const prompt = `You are an expert Bangladeshi school/college teacher reading a printed/handwritten question paper from the attached ${isSinglePdf ? "PDF" : "page images"} and preparing an official Answer Sheet (উত্তরপত্র / Model Answer Key).

${input.title ? `Preferred Title: ${input.title}` : "Detect the exam/paper title, class, subject, and total marks from the header if visible."}

Read every question across all pages in exact reading order and generate accurate, complete answers for every question and sub-question. Match the depth and length to the class level shown on the paper header (simpler and shorter for Classes 6–8; full detailed board-standard steps and paragraphs for Classes 9–12).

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
    return { ok: false, error: "Could not extract questions and answers from the uploaded paper. Please try clearer images." };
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
