import { describe, expect, it } from "vitest";
import { readDrafts } from "@/lib/ai/extract";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";
import { buildFingerprint } from "@/lib/question-fingerprint";
import {
  gapFillCount,
  isGapFillWordsType,
  isWordBoxKey,
  shuffleWordBox,
  wordBoxCommaList,
  wordBoxEntries,
} from "@/lib/group-kinds";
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

const wordsType: CurriculumQuestionType = {
  ...gapType,
  key: "gap_fill_words",
  label: "Fill in the blanks (words from the box)",
};

const wordsDraft: QuestionDraft = {
  ...draft,
  stem: "<p>We live (a) ______ a society and serve (j) ______ peace.</p>",
  passage: "<p>with at a the dislike responsible to of privilege in</p>",
  gapAnswers: [
    "in",
    "with",
    "responsible",
    "to",
    "of",
    "dislike",
    "the",
    "privilege",
    "a",
    "at",
  ],
  marks: 10,
};

describe("word-box gap-fill questions", () => {
  it("keeps ten answers through validation", () => {
    const result = validateQuestionDraft(wordsDraft);
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.marks).toBe(10);
    expect(result.payload.gapAnswers).toHaveLength(10);
    expect(result.payload.passage).toContain("privilege");
  });

  it("asks the model for a ten-word box and ten answers", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 2nd Paper",
      chapters: [{ id: "grammar", title: "Grammar", lessons: ["Gap filling"] }],
      type: "CQ",
      amount: 1,
      language: "EN",
      webSearch: false,
      questionType: wordsType,
    });
    expect(prompt).toContain("words from the box");
    expect(prompt).toContain("exactly ten gaps");
    expect(prompt).toContain("separated by commas");
    expect(prompt).toContain('"gapAnswers"');
    expect(prompt).toContain('"passage"');
  });

  it("asks for a five-word box when the run chooses five", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 2nd Paper",
      chapters: [{ id: "grammar", title: "Grammar", lessons: ["Gap filling"] }],
      type: "CQ",
      amount: 1,
      language: "EN",
      webSearch: false,
      questionType: wordsType,
      itemCount: 5,
    });
    expect(prompt).toContain("exactly five words");
    expect(prompt).toContain("exactly five gaps");
    expect(prompt).toContain('up to "(e) ______"');
    expect(prompt).toContain("in, with, responsible, to, of");
    expect(prompt).toContain('"marks":5');
  });

  it("keeps a multi-word entry whole in the box", () => {
    expect(wordBoxEntries("look after, take care, responsible")).toEqual([
      "look after",
      "take care",
      "responsible",
    ]);
  });

  it("reads an older space-separated box as single words", () => {
    expect(wordBoxCommaList("with at a the")).toBe("with, at, a, the");
  });
});

describe("shuffling the word box", () => {
  it("keeps every entry and moves them out of answer order", () => {
    const box = "study, get, prepare, follow, work";
    const shuffled = shuffleWordBox(box);
    expect(wordBoxEntries(shuffled).sort()).toEqual(wordBoxEntries(box).sort());
    expect(shuffled).not.toBe(box);
  });

  it("swaps two entries when the shuffle happens to repeat the order", () => {
    expect(shuffleWordBox("one, two, three", () => 0.9999)).toBe(
      "two, one, three",
    );
  });

  it("keeps the paragraph wrapper of an authored box", () => {
    const shuffled = shuffleWordBox("<p>in, with, responsible, to</p>");
    expect(shuffled).toMatch(/^<p>.*<\/p>$/);
    expect(wordBoxEntries(shuffled)).toHaveLength(4);
  });

  it("normalises an older space-separated box to commas", () => {
    const shuffled = shuffleWordBox("with vital maintain from", () => 0.9999);
    expect(shuffled).toBe("vital, with, maintain, from");
  });

  it("leaves a one-word or empty box alone", () => {
    expect(shuffleWordBox("brave")).toBe("brave");
    expect(shuffleWordBox("")).toBe("");
  });
});

describe("verb-box type keys", () => {
  it("uses the word-box layout and ten gaps", () => {
    expect(isWordBoxKey("right_form_of_verbs_box")).toBe(true);
    expect(
      isGapFillWordsType({ key: "right_form_of_verbs_box", shape: "gap_fill" }),
    ).toBe(true);
    expect(gapFillCount({ key: "right_form_of_verbs_box", shape: "gap_fill" })).toBe(
      10,
    );
    expect(isGapFillWordsType({ key: "gap_fill_passage", shape: "gap_fill" })).toBe(
      false,
    );
  });
});

const verbBoxType: CurriculumQuestionType = {
  ...gapType,
  key: "right_form_of_verbs_box",
  label: "Right form of verbs (Box)",
  instruction:
    "Complete the following text with right form of the verbs given in the box.",
};

const verbBoxDraft: QuestionDraft = {
  ...draft,
  stem: "<p>A student who (a) ______ regularly can (j) ______ a good citizen.</p>",
  passage: "<p>study, get, prepare, follow, work, succeed, neglect, go, take, become</p>",
  gapAnswers: [
    "studies",
    "get",
    "prepare",
    "follow",
    "works",
    "succeed",
    "neglect",
    "goes",
    "takes",
    "become",
  ],
  marks: 10,
  questionTypeKey: "right_form_of_verbs_box",
};

describe("right-form-of-verbs box gap-fill", () => {
  it("asks the model for a ten-verb box and ten answers", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 2nd Paper",
      chapters: [{ id: "grammar", title: "Grammar", lessons: ["Right form of verbs"] }],
      type: "CQ",
      amount: 1,
      language: "EN",
      webSearch: false,
      questionType: verbBoxType,
    });
    expect(prompt).toContain("right form of verbs");
    expect(prompt).toContain("base forms of the verbs");
    expect(prompt).toContain("exactly ten gaps");
    expect(prompt).toContain('up to "(j) ______"');
    expect(prompt).toContain("correct form of the box verb");
    expect(prompt).toContain('"marks":10');
  });

  it("uses the ten-gap verb sample rather than the five-gap shape default", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 2nd Paper",
      chapters: [{ id: "grammar", title: "Grammar", lessons: ["Right form of verbs"] }],
      type: "CQ",
      amount: 1,
      language: "EN",
      webSearch: false,
      questionType: verbBoxType,
    });
    expect(prompt).toContain("study, get, prepare, follow");
    expect(prompt).toContain('"(j) ______"');
    expect(prompt).not.toContain("fifth answer");
  });

  it("asks for a five-verb box when the run chooses five", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 2nd Paper",
      chapters: [{ id: "grammar", title: "Grammar", lessons: ["Right form of verbs"] }],
      type: "CQ",
      amount: 1,
      language: "EN",
      webSearch: false,
      questionType: verbBoxType,
      itemCount: 5,
    });
    expect(prompt).toContain("exactly five words");
    expect(prompt).toContain("exactly five gaps");
    expect(prompt).toContain('up to "(e) ______"');
    expect(prompt).toContain("study, get, prepare, follow, work");
    expect(prompt).toContain('"marks":5');
    expect(prompt).not.toContain('"(j) ______"');
  });

  it("keeps ten verb answers through validation and draft reading", () => {
    const result = validateQuestionDraft(verbBoxDraft);
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.marks).toBe(10);
    expect(result.payload.gapAnswers).toHaveLength(10);

    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: verbBoxDraft.stem,
            passage: verbBoxDraft.passage,
            gapAnswers: verbBoxDraft.gapAnswers,
            parts: [],
            marks: 10,
          },
        ],
      }),
    );
    expect(drafts?.[0].gapAnswers).toEqual(verbBoxDraft.gapAnswers);
  });
});
