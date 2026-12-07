import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";

const tagType: CurriculumQuestionType = {
  key: "tag_questions",
  label: "Tag Questions",
  labelBn: "ট্যাগ প্রশ্ন",
  instruction: "Make tag questions of these statements.",
  instructionBn: "বাক্যগুলোর ট্যাগ প্রশ্ন তৈরি কর।",
  shape: "topic",
  perItemMarks: 1,
  defaultChoose: 1,
};

const pairType: CurriculumQuestionType = {
  key: "fill_in_the_blanks",
  label: "Fill in the blanks",
  labelBn: "শূন্যস্থান পূরণ",
  instruction: "Fill in the blanks.",
  instructionBn: "শূন্যস্থান পূরণ কর।",
  shape: "pair",
  perItemMarks: 1,
  defaultChoose: 5,
};

function promptFor(questionType: CurriculumQuestionType) {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName: "English 2nd Paper",
    chapters: [
      { id: "grammar", title: "Grammar", lessons: ["Tag questions"] },
    ],
    type: "CQ",
    amount: 1,
    language: "EN",
    webSearch: false,
    questionType,
  });
}

describe("tag-question prompts", () => {
  it("puts the blank into the item text and keeps only the tag as the answer", () => {
    const prompt = promptFor(tagType);
    expect(prompt).toContain('", ______?"');
    expect(prompt).toContain("six underscores");
    expect(prompt).toContain(
      "Everyone wants to be successful in life, ______?",
    );
    expect(prompt).toContain(`"answer":"don't they?"`);
  });

  it("keeps the one-part written shape with the type's per-item marks", () => {
    const prompt = promptFor(tagType);
    expect(prompt).toContain('set "stem" to ""');
    expect(prompt).toContain('exactly one part with key "a"');
    expect(prompt).toContain('"marks":1');
  });

  it("tells other written items to print a blank where the pupil writes", () => {
    const prompt = promptFor(pairType);
    expect(prompt).toContain("six underscores (______)");
    expect(prompt).toContain("Never leave the place empty");
    expect(prompt).toContain("only the text that fills such a blank");
  });
});
