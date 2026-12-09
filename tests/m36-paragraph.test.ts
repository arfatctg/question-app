import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";

const paragraphType: CurriculumQuestionType = {
  key: "paragraph_en",
  label: "Paragraph",
  labelBn: "Paragraph",
  instruction: "Paragraph",
  instructionBn: "Paragraph",
  shape: "topic",
  perItemMarks: 10,
  defaultChoose: 1,
};

function promptFor() {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName: "English 2nd Paper",
    chapters: [
      { id: "writing", title: "Writing", lessons: ["Paragraph"] },
    ],
    type: "CQ",
    amount: 1,
    language: "EN",
    webSearch: false,
    questionType: paragraphType,
  });
}

describe("paragraph prompts", () => {
  it("asks for the board lead sentence and 250-word instruction", () => {
    const prompt = promptFor();
    expect(prompt).toContain('set "stem" to ""');
    expect(prompt).toContain('exactly one part with key "a"');
    expect(prompt).toContain("Write a paragraph in 250 words on 'Topic'.");
    expect(prompt).toContain(
      'Never use the "by answering the following questions" hint format',
    );
    expect(prompt).toContain("230 to 260 words");
    expect(prompt).toContain('Set "marks" and the part\'s "marks" to 10');
  });

  it("shows the board-paper sample with a full-length answer", () => {
    const prompt = promptFor();
    expect(prompt).toContain(
      "Load-shedding causes many problems in our daily life. Write a paragraph in 250 words on 'Load-shedding'.",
    );
    expect(prompt).toContain('"marks":10');
    const answer = prompt.match(/"answer":"([^"]+)"/)?.[1] ?? "";
    const words = answer.split(/\s+/).filter(Boolean).length;
    expect(words).toBeGreaterThanOrEqual(230);
    expect(words).toBeLessThanOrEqual(260);
  });

  it("leaves the Bangla paragraph type on the generic rule", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "Bangla 2nd Paper",
      chapters: [
        { id: "writing", title: "Writing", lessons: ["Paragraph"] },
      ],
      type: "CQ",
      amount: 1,
      language: "BN",
      webSearch: false,
      questionType: {
        ...paragraphType,
        key: "paragraph",
        labelBn: "অনুচ্ছেদ",
        perItemMarks: 5,
      },
    });
    expect(prompt).not.toContain("Write a paragraph in 250 words");
  });
});
