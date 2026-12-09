import { describe, expect, it } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import {
  essayTypeMarks,
  type CurriculumQuestionType,
} from "@/lib/generation-request";

const essayType: CurriculumQuestionType = {
  key: "essay",
  label: "Essay",
  labelBn: "রচনা",
  instruction: "Write an essay:",
  instructionBn: "রচনা লিখ:",
  shape: "topic",
  perItemMarks: 10,
  defaultChoose: 1,
};

function promptFor(
  subjectName: string,
  language: "EN" | "BN" | "MIXED" = "EN",
) {
  return buildCurriculumPrompt({
    className: "Nine",
    subjectName,
    chapters: [
      { id: "writing", title: "Writing", lessons: ["Composition"] },
    ],
    type: "CQ",
    amount: 1,
    language,
    webSearch: false,
    questionType: essayType,
  });
}

describe("English composition prompts", () => {
  it("asks for the board lead sentences and the narrating instruction", () => {
    const prompt = promptFor("English 2nd Paper");
    expect(prompt).toContain('set "stem" to ""');
    expect(prompt).toContain('exactly one part with key "a"');
    expect(prompt).toContain('Write a short composition on \'Topic\' narrating');
    expect(prompt).toContain(
      'never use the "by answering the following questions" hint format',
    );
    expect(prompt).toContain("250 to 300 words");
    expect(prompt).toContain('Set "marks" and the part\'s "marks" to 20');
    expect(prompt).not.toContain('"text":"the item exactly as it will print"');
  });

  it("shows the childhood composition sample with a full-length answer", () => {
    const prompt = promptFor("English 2nd Paper");
    expect(prompt).toContain(
      "Childhood is the most memorable part in every man's life. It is full of many sweet memories. Write a short composition on 'Your Childhood' narrating how you passed your childhood with your parents, your school experience, any special occasion in your childhood, your village life, etc.",
    );
    expect(prompt).toContain('"marks":20');
    const answer = prompt.match(/"answer":"([^"]+)"/)?.[1] ?? "";
    const words = answer
      .replace(/<br>/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;
    expect(words).toBeGreaterThanOrEqual(250);
    expect(words).toBeLessThanOrEqual(300);
  });

  it("keeps the shared essay row at 10 marks for the English 1st Paper", () => {
    const prompt = promptFor("English 1st Paper");
    expect(prompt).toContain('Write a short composition on \'Topic\' narrating');
    expect(prompt).toContain('Set "marks" and the part\'s "marks" to 10');
    expect(prompt).not.toContain('"marks":20');
  });

  it("leaves the Bangla essay type on the generic rule", () => {
    const prompt = promptFor("Bangla 2nd Paper", "BN");
    expect(prompt).not.toContain("Write a short composition on");
    expect(prompt).toContain('"answer":"the model answer or the marking points"');
  });

  it("uses the Bangla composition sample for a Bangla run", () => {
    const prompt = promptFor("English 2nd Paper", "BN");
    expect(prompt).toContain("শিরোনামে একটি সংক্ষিপ্ত রচনা লেখ");
    expect(prompt).toContain('"language":"BN"');
    expect(prompt).not.toContain('"text":"Childhood is the most memorable part');
  });
});

describe("essay marks by subject", () => {
  it("gives the English 2nd Paper composition 20 marks", () => {
    expect(essayTypeMarks(essayType, "English 2nd Paper")).toBe(20);
  });

  it("keeps every other subject on the registry marks", () => {
    expect(essayTypeMarks(essayType, "English 1st Paper")).toBe(10);
    expect(essayTypeMarks(essayType, "Bangla 2nd Paper")).toBe(10);
  });
});
