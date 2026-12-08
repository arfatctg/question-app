import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";

const punctuationType: CurriculumQuestionType = {
  key: "punctuation",
  label: "Punctuation",
  labelBn: "বিরাম চিহ্ন",
  instruction: "Use the correct punctuation marks:",
  instructionBn: "সঠিক বিরাম চিহ্ন বসাও:",
  shape: "pair",
  perItemMarks: 1,
  defaultChoose: 5,
};

function promptFor() {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName: "English 2nd Paper",
    chapters: [
      { id: "grammar", title: "Grammar", lessons: ["Punctuation"] },
    ],
    type: "CQ",
    amount: 1,
    language: "EN",
    webSearch: false,
    questionType: punctuationType,
  });
}

describe("punctuation prompts", () => {
  it("asks for one unpunctuated passage in a lone part", () => {
    const prompt = promptFor();
    expect(prompt).toContain('set "stem" to ""');
    expect(prompt).toContain('exactly one part with key "a"');
    expect(prompt).toContain("every letter in lower case");
    expect(prompt).toContain("no punctuation mark at all");
    expect(prompt).toContain("capital letter at the start of every sentence");
    expect(prompt).toContain('Set "marks" and the part\'s "marks" to 5');
  });

  it("shows the board-paper sample with its punctuated answer", () => {
    const prompt = promptFor();
    expect(prompt).toContain(
      "did people use stamps in those days asked rafiq yes answered mr jamal",
    );
    expect(prompt).toContain("Did people use stamps in those days? asked Rafiq.");
    expect(prompt).toContain('"marks":5');
  });
});
