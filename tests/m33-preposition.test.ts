import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";

const prepositionType: CurriculumQuestionType = {
  key: "preposition",
  label: "Preposition",
  labelBn: "Preposition",
  instruction: "Complete the text with suitable prepositions.",
  instructionBn: "উপযুক্ত preposition ব্যবহার করে টেক্সটটি সম্পূর্ণ কর।",
  shape: "topic",
  perItemMarks: 1,
  defaultChoose: 10,
};

function promptFor() {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName: "English 2nd Paper",
    chapters: [
      { id: "grammar", title: "Grammar", lessons: ["Preposition"] },
    ],
    type: "CQ",
    amount: 1,
    language: "EN",
    webSearch: false,
    questionType: prepositionType,
  });
}

describe("preposition prompts", () => {
  it("asks for one paragraph with five bare preposition gaps", () => {
    const prompt = promptFor();
    expect(prompt).toContain('set "passage" to ""');
    expect(prompt).toContain('"(a) ______"');
    expect(prompt).toContain("six-underscore blank");
    expect(prompt).toContain("different preposition for each gap");
    expect(prompt).toContain("exactly five prepositions");
  });

  it("shows the board-paper sample with its answers", () => {
    const prompt = promptFor();
    expect(prompt).toContain(
      "those who hanker (a) ______ money cannot enjoy mental peace",
    );
    expect(prompt).toContain(
      '"gapAnswers":["after","to","for","about","with"]',
    );
    expect(prompt).toContain('"marks":5');
  });
});
