import { describe, expect, it } from "vitest";
import { readDrafts } from "@/lib/ai/extract";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  isCqPayload,
  parseQuestionPayload,
  readDraftFromForm,
  validateQuestionDraft,
  type QuestionDraft,
} from "@/lib/questions";

const gapType: CurriculumQuestionType = {
  key: "gap_fill_passage",
  label: "Fill in the gaps (passage)",
  labelBn: "অনুচ্ছেদের শূন্যস্থান পূরণ",
  instruction: "Fill in the gaps (passage)",
  instructionBn: "অনুচ্ছেদের শূন্যস্থান পূরণ",
  shape: "gap_fill",
  perItemMarks: 1,
  defaultChoose: 1,
};

const draft: QuestionDraft = {
  type: "CQ",
  language: "EN",
  stem: "<p>Pritilata was born in (a) ______ in 1911.</p>",
  options: [],
  correctIndex: 0,
  explanation: "",
  parts: [],
  marks: 5,
  source: "",
  passage: "<p>Pritilata Waddedar was a Bengali revolutionary.</p>",
  gapAnswers: ["Chittagong", "1911", "revolutionary", "school", "brave"],
};

describe("gap-fill questions", () => {
  it("keeps the boxed text and gap answers through validation", () => {
    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.marks).toBe(5);
    if (!isCqPayload(result.payload)) throw new Error("expected a CQ payload");
    expect(result.payload.passage).toContain("Pritilata Waddedar");
    expect(result.payload.gapAnswers).toEqual(draft.gapAnswers);
  });

  it("survives a payload round trip", () => {
    const result = validateQuestionDraft(draft);
    if (!result.ok || !isCqPayload(result.payload)) {
      throw new Error("draft should validate as CQ");
    }
    const parsed = parseQuestionPayload(JSON.parse(JSON.stringify(result.payload)));
    if (!parsed || !isCqPayload(parsed)) throw new Error("expected a CQ payload");
    expect(parsed.passage).toBe(result.payload.passage);
    expect(parsed.gapAnswers).toEqual(draft.gapAnswers);
  });

  it("leaves both fields out when they are empty", () => {
    const result = validateQuestionDraft({
      ...draft,
      passage: "  ",
      gapAnswers: ["", "", "", "", ""],
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.payload.passage).toBeUndefined();
    expect(result.payload.gapAnswers).toBeUndefined();
  });

  it("counts the boxed text as part of the fingerprint", () => {
    const first = validateQuestionDraft(draft);
    const second = validateQuestionDraft({ ...draft, passage: "<p>Another text.</p>" });
    if (!first.ok || !second.ok) throw new Error("drafts should validate");
    expect(buildFingerprint("CQ", first.payload)).not.toBe(
      buildFingerprint("CQ", second.payload),
    );
  });

  it("reads the composer's fields from the form", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("stem", draft.stem);
    form.set("passage", draft.passage ?? "");
    form.set("marks", "5");
    draft.gapAnswers?.forEach((answer, index) => {
      form.set(`gap_answer_${index}`, answer);
    });
    const parsed = readDraftFromForm(form);
    expect(parsed.passage).toBe(draft.passage);
    // The form always posts ten answer slots; the blanks are dropped in validation.
    expect(parsed.gapAnswers?.slice(0, 5)).toEqual(draft.gapAnswers);
    expect(parsed.gapAnswers?.slice(5).every((answer) => answer === "")).toBe(
      true,
    );
  });

  it("asks the model for a passage and five answers", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 1st Paper",
      chapters: [{ id: "unit-10", title: "Unit 10", lessons: ["Lesson 3"] }],
      type: "CQ",
      amount: 2,
      language: "EN",
      webSearch: false,
      questionType: gapType,
    });
    expect(prompt).toContain("অনুচ্ছেদের শূন্যস্থান পূরণ");
    expect(prompt).toContain('"passage"');
    expect(prompt).toContain('"gapAnswers"');
  });

  it("keeps generated passage and answers when reading drafts", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: "Pritilata was born in (a) ______.",
            passage: "Pritilata Waddedar was a Bengali revolutionary.",
            gapAnswers: ["Chittagong", "1911", "teacher", "school", "brave"],
            parts: [],
            marks: 5,
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts?.[0].passage).toContain("Pritilata");
    expect(drafts?.[0].gapAnswers).toHaveLength(5);
  });
});
