import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";

const connectorsType: CurriculumQuestionType = {
  key: "connectors",
  label: "Connectors",
  labelBn: "Connectors",
  instruction: "Complete the passage using suitable connectors.",
  instructionBn: "উপযুক্ত connector ব্যবহার করে অনুচ্ছেদটি সম্পূর্ণ কর।",
  shape: "topic",
  perItemMarks: 1,
  defaultChoose: 1,
};

function promptFor() {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName: "English 2nd Paper",
    chapters: [
      { id: "grammar", title: "Grammar", lessons: ["Connectors"] },
    ],
    type: "CQ",
    amount: 1,
    language: "EN",
    webSearch: false,
    questionType: connectorsType,
  });
}

describe("connectors prompts", () => {
  it("asks for one paragraph with five bare connector gaps", () => {
    const prompt = promptFor();
    expect(prompt).toContain('set "passage" to ""');
    expect(prompt).toContain('"(a) ______"');
    expect(prompt).toContain("six-underscore blank");
    expect(prompt).toContain("different connector for each gap");
    expect(prompt).toContain("exactly five connectors");
  });

  it("shows the board-paper sample with its answers", () => {
    const prompt = promptFor();
    expect(prompt).toContain(
      "Student life is the best time in life (a) ______ almost every student",
    );
    expect(prompt).toContain(
      '"gapAnswers":["because","and","but","Besides","as well as"]',
    );
    expect(prompt).toContain('"marks":5');
  });
});
