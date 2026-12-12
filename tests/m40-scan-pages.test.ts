import { describe, expect, it } from "vitest";
import {
  buildExtractionPrompt,
  filterDuplicateQuestions,
  scanQuestionKey,
  type ExtractedQuestion,
} from "@/lib/ai/extract";

function scanned(
  id: string,
  fingerprint: string | null,
  preview: string,
): ExtractedQuestion {
  return {
    id,
    preview,
    valid: true,
    error: null,
    fingerprint,
    questionId: null,
    draft: {
      type: "MCQ",
      language: "EN",
      stem: preview,
      options: [],
      correctIndex: -1,
      explanation: "",
      parts: [],
      marks: 1,
      source: "",
    },
  };
}

describe("scanning a paper across pages", () => {
  it("keeps a page to its own questions and finishes only a cut-off one", () => {
    const prompt = buildExtractionPrompt(undefined, {
      pageNumber: 2,
      pageCount: 3,
      hasNextPage: true,
    });

    expect(prompt).toContain("Return only the questions that start on page 2.");
    expect(prompt).toContain(
      "never list a question, option, part, table or passage whose number or heading starts there",
    );
    expect(prompt).toContain(
      "finish a question that is visibly cut off at the bottom of this page",
    );
  });

  it("returns a passage-only page as its own passage item", () => {
    const prompt = buildExtractionPrompt(undefined, {
      pageNumber: 1,
      pageCount: 2,
      hasNextPage: true,
    });

    expect(prompt).toContain(
      "prints only a reading passage and no numbered question",
    );
    expect(prompt).toContain('"parts":[]');
    expect(prompt).toContain(
      "Never return the next page's numbered questions from this page",
    );
  });

  it("does not attach a next page after the last one", () => {
    const prompt = buildExtractionPrompt(undefined, {
      pageNumber: 3,
      pageCount: 3,
      hasNextPage: false,
    });

    expect(prompt).toContain("Nothing follows this page in the scan.");
    expect(prompt).not.toContain(
      "The second image is the start of the next page",
    );
  });
});

describe("dropping questions another page already read", () => {
  it("drops repeats across pages and within one page, then renumbers", () => {
    const seen = new Set<string>();
    const firstPage = filterDuplicateQuestions(
      [
        scanned("a", "fp-mcq", "Choose the correct answer"),
        scanned("b", "fp-cq", "Write a paragraph"),
      ],
      seen,
      "p1q",
    );
    expect(firstPage.map((question) => question.id)).toEqual([
      "p1q1",
      "p1q2",
    ]);

    const secondPage = filterDuplicateQuestions(
      [
        scanned("c", "fp-cq", "Write a paragraph"),
        scanned("d", "fp-new", "Read the passage and answer"),
        scanned("e", "fp-new", "Read the passage and answer"),
      ],
      seen,
      "p2q",
    );
    expect(secondPage.map((question) => question.id)).toEqual(["p2q1"]);
    expect(secondPage[0].fingerprint).toBe("fp-new");
  });

  it("falls back to the normalized preview without a fingerprint", () => {
    const first = scanned("a", null, "Choose the correct answer");
    const second = scanned("b", null, "Choose the correct answer");
    expect(scanQuestionKey(first)).toBe(scanQuestionKey(second));

    const seen = new Set([scanQuestionKey(first)]);
    expect(filterDuplicateQuestions([second], seen, "p2q")).toHaveLength(0);
  });

  it("renumbers the questions it keeps on a page", () => {
    const kept = filterDuplicateQuestions(
      [scanned("a", "fp-1", "One"), scanned("b", "fp-2", "Two")],
      new Set<string>(),
      "p3q",
    );
    expect(kept.map((question) => question.id)).toEqual(["p3q1", "p3q2"]);
  });
});
