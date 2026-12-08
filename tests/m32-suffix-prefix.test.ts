import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";

const suffixType: CurriculumQuestionType = {
  key: "suffix_prefix",
  label: "Suffix and Prefix",
  labelBn: "Suffix and Prefix",
  instruction: "Complete the text with suffixes and prefixes.",
  instructionBn: "শব্দে suffix ও prefix যোগ কর।",
  shape: "topic",
  perItemMarks: 1,
  defaultChoose: 1,
};

function promptFor() {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName: "English 2nd Paper",
    chapters: [
      { id: "grammar", title: "Grammar", lessons: ["Suffix and prefix"] },
    ],
    type: "CQ",
    amount: 1,
    language: "EN",
    webSearch: false,
    questionType: suffixType,
  });
}

describe("suffix and prefix prompts", () => {
  it("asks for one paragraph with five root-word gaps and no boxed passage", () => {
    const prompt = promptFor();
    expect(prompt).toContain('set "passage" to ""');
    expect(prompt).toContain('"(a) ______ (root) ______"');
    expect(prompt).toContain('up to "(e) ______ (root) ______"');
    expect(prompt).toContain("exactly five completed words");
    expect(prompt).toContain("never the root");
  });

  it("shows the paired-gap sample with the derived answers", () => {
    const prompt = promptFor();
    expect(prompt).toContain(
      "An honest man is not (a) ______ (harm) ______ to anybody.",
    );
    expect(prompt).toContain(
      '"gapAnswers":["harmful","injustice","uncomfortable","responsible","prosperity"]',
    );
    expect(prompt).toContain('"marks":5');
  });
});
