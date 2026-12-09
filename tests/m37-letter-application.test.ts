import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import {
  parseCurriculumGenerationRequest,
  type CurriculumQuestionType,
  type LetterMode,
} from "@/lib/generation-request";

const letterType: CurriculumQuestionType = {
  key: "letter",
  label: "Letter/Application",
  labelBn: "পত্র/আবেদন",
  instruction: "Write a letter or an application:",
  instructionBn: "পত্র/আবেদন লিখ:",
  shape: "topic",
  perItemMarks: 10,
  defaultChoose: 1,
};

function promptFor(
  letterMode: LetterMode | null,
  language: "EN" | "BN" | "MIXED" = "EN",
) {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName: "English 2nd Paper",
    chapters: [{ id: "writing", title: "Writing", lessons: ["Letter"] }],
    type: "CQ",
    amount: 1,
    language,
    webSearch: false,
    questionType: letterType,
    letterMode,
  });
}

const parseBase = {
  chapterIds: ["chapter-1"],
  availableChapterIds: ["chapter-1"],
  availableTypes: ["letter"],
  language: "EN",
  webSearch: false,
};

describe("letter and application prompts", () => {
  it("writes the board application item and a full application answer", () => {
    const prompt = promptFor("application");
    expect(prompt).toContain('set "stem" to ""');
    expect(prompt).toContain('exactly one part with key "a"');
    expect(prompt).toContain("Imagine, you are a student of");
    expect(prompt).toContain("praying for");
    expect(prompt).toContain("Headmaster");
    expect(prompt).toContain("Subject:");
    expect(prompt).toContain("Yours obediently");
    expect(prompt).toContain("<br>");
    expect(prompt).toContain('"marks":10');
    expect(prompt).not.toContain('"text":"the item exactly as it will print"');
  });

  it("writes the informal letter item and a full letter answer", () => {
    const prompt = promptFor("letter");
    expect(prompt).toContain("Suppose you are Rahim");
    expect(prompt).toContain("write a letter to your friend Rifat");
    expect(prompt).toContain("Dear Rifat");
    expect(prompt).toContain("Yours ever");
    expect(prompt).toContain("<br>");
    expect(prompt).not.toContain("praying for");
  });

  it("uses the Bangla board sample for a Bangla run", () => {
    const prompt = promptFor("application", "BN");
    expect(prompt).toContain("মনে কর, তুমি নূরপুর উচ্চ বিদ্যালয়ের");
    expect(prompt).toContain("বরাবর");
    expect(prompt).toContain('"language":"BN"');
    expect(prompt).not.toContain("Imagine, you are a student of Nurpur");
  });
});

describe("letter mode parsing", () => {
  it("keeps the chosen application mode on the selection", () => {
    const result = parseCurriculumGenerationRequest({
      ...parseBase,
      selections: [{ key: "letter", amount: "2", letterMode: "application" }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.types).toEqual([
      { key: "letter", amount: 2, letterMode: "application" },
    ]);
  });

  it("leaves the mode unset when none was sent, and the prompt writes a letter", () => {
    const result = parseCurriculumGenerationRequest({
      ...parseBase,
      selections: [{ key: "letter", amount: "1" }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.types).toEqual([{ key: "letter", amount: 1 }]);
    expect(promptFor(null)).toContain("write a letter to your friend");
  });

  it("rejects a mode that is neither letter nor application", () => {
    const result = parseCurriculumGenerationRequest({
      ...parseBase,
      selections: [{ key: "letter", amount: "1", letterMode: "email" }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("Choose letter or application.");
    }
  });
});
