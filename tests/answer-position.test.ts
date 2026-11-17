import { describe, expect, it } from "vitest";
import { spreadCorrectOptions } from "@/lib/ai/answer-position";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { QuestionDraft } from "@/lib/questions";

function mcq(overrides: Partial<QuestionDraft> = {}): QuestionDraft {
  return {
    type: "MCQ",
    language: "BN",
    stem: "অর্থনীতি সম্পর্কে প্রশ্ন",
    options: ["এক", "দুই", "তিন", "চার"],
    correctIndex: 0,
    explanation: "",
    parts: [],
    marks: 1,
    source: "",
    ...overrides,
  };
}

describe("spreadCorrectOptions", () => {
  it("keeps the correct option's text with its index", () => {
    const [draft] = spreadCorrectOptions([mcq({ correctIndex: 2 })]);
    expect(draft.options[draft.correctIndex]).toBe("তিন");
    expect([...draft.options].sort()).toEqual(["এক", "চার", "তিন", "দুই"].sort());
  });

  it("moves the correct answer off the first position", () => {
    const drafts = spreadCorrectOptions(
      Array.from({ length: 400 }, () => mcq()),
    );
    const counts = [0, 0, 0, 0];
    for (const draft of drafts) counts[draft.correctIndex] += 1;
    for (const count of counts) {
      expect(count).toBeGreaterThan(50);
      expect(count).toBeLessThan(150);
    }
  });

  it("is deterministic for a given random source", () => {
    const first = spreadCorrectOptions([mcq()], () => 0.25);
    const second = spreadCorrectOptions([mcq()], () => 0.25);
    expect(second[0].options).toEqual(first[0].options);
    expect(second[0].correctIndex).toBe(first[0].correctIndex);
  });

  it("leaves a question with no marked answer alone", () => {
    const draft = mcq({ correctIndex: -1 });
    const [result] = spreadCorrectOptions([draft]);
    expect(result).toBe(draft);
  });

  it("leaves creative questions alone", () => {
    const draft = mcq({
      type: "CQ",
      options: [],
      correctIndex: -1,
      parts: [
        {
          key: "a",
          text: "প্রথম অংশ",
          marks: 1,
          answer: "",
          kind: "text",
          options: [],
          correctIndex: -1,
        },
      ],
    });
    expect(spreadCorrectOptions([draft])[0]).toBe(draft);
  });

  it("keeps empty option slots empty", () => {
    const [draft] = spreadCorrectOptions(
      [mcq({ options: ["এক", "", "তিন", ""], correctIndex: 2 })],
    );
    expect(draft.options[1]).toBe("");
    expect(draft.options[3]).toBe("");
    expect(draft.options[draft.correctIndex]).toBe("তিন");
    expect(draft.options.filter(Boolean).sort()).toEqual(["এক", "তিন"].sort());
  });
});

describe("buildCurriculumPrompt answer placement", () => {
  it("asks for the correct option to vary across A to D", () => {
    const prompt = buildCurriculumPrompt({
      className: "Class 9",
      subjectName: "Economics",
      chapters: [{ id: "c1", title: "Chapter 1" }],
      type: "MCQ",
      amount: 5,
      language: "BN",
      webSearch: false,
    });
    expect(prompt).toContain("Vary where the correct option sits");
  });

  it("does not anchor the sample answer at the first option", () => {
    const prompt = buildCurriculumPrompt({
      className: "Class 9",
      subjectName: "Economics",
      chapters: [{ id: "c1", title: "Chapter 1" }],
      type: "MCQ",
      amount: 5,
      language: "BN",
      webSearch: false,
    });
    expect(prompt).not.toContain('"correctIndex":0');
  });
});
