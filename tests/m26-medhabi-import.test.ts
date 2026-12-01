import { describe, expect, it } from "vitest";
import {
  convertMedhabiQuestion,
  flattenDraftBlocks,
  latexToText,
  partMarks,
  splitCqParts,
  textToHtml,
  type MedhabiQuestion,
} from "@/lib/imports/medhabi";

function item(overrides: Partial<MedhabiQuestion> = {}): MedhabiQuestion {
  return {
    id: "q1",
    chapterId: "c1",
    questionText: "প্রশ্ন",
    answerText: null,
    explanationText: null,
    options: null,
    questionType: "সৃজনশীল প্রশ্ন",
    questionLevel: null,
    mcqSolutionIndex: null,
    marks: 1,
    hasImage: false,
    ...overrides,
  };
}

describe("medhabi LaTeX conversion", () => {
  it("converts fractions, roots, Greek letters and operators", () => {
    expect(latexToText(String.raw`$\frac{\text{১}}{\text{২৪}}$ অংশ`)).toBe(
      "(১)/(২৪) অংশ",
    );
    expect(
      latexToText(String.raw`\sqrt{২} + \sqrt[৩]{৮} \times \pi`),
    ).toBe("√(২) + ³√(৮) × π");
    expect(latexToText(String.raw`\angle ABC = 90^{\circ}`)).toBe(
      "∠ ABC = 90°",
    );
    expect(latexToText(String.raw`\therefore x \leq ৫`)).toBe(
      "∴ x ≤ ৫",
    );
  });

  it("converts chemistry and scripts", () => {
    expect(latexToText(String.raw`\mathrm{CO_2} \rightarrow \mathrm{CO}`)).toBe(
      "CO₂ → CO",
    );
    expect(latexToText(String.raw`১০^{-৩}`)).toBe("১০⁻³");
  });

  it("keeps unknown commands readable", () => {
    expect(latexToText(String.raw`\unknown{x}`)).toBe("unknown{x}".replace(/[{}]/g, ""));
  });
});

describe("medhabi Draft.js text", () => {
  it("flattens blocks and reports atomic images", () => {
    const value = JSON.stringify({
      blocks: [
        { type: "atomic", text: " " },
        { type: "unstyled", text: "ক. প্রথম অংশ" },
        { type: "unstyled", text: "খ. দ্বিতীয় অংশ" },
      ],
    });
    expect(flattenDraftBlocks(value)).toEqual({
      text: "ক. প্রথম অংশ\nখ. দ্বিতীয় অংশ",
      hasAtomic: true,
    });
  });

  it("leaves ordinary text alone", () => {
    expect(flattenDraftBlocks("সাধারণ প্রশ্ন")).toEqual({
      text: "সাধারণ প্রশ্ন",
      hasAtomic: false,
    });
  });
});

describe("medhabi CQ splitting", () => {
  it("splits a shared stem and Bengali markers", () => {
    const split = splitCqParts(
      "উদ্দীপক অংশ।\nক. প্রথম প্রশ্ন?\nখ. দ্বিতীয় প্রশ্ন?\nগ. তৃতীয় প্রশ্ন?",
    );
    expect(split.stem).toBe("উদ্দীপক অংশ।");
    expect(split.parts.map((part) => part.label)).toEqual(["ক", "খ", "গ"]);
    expect(split.parts[1]?.text).toBe("দ্বিতীয় প্রশ্ন?");
  });

  it("handles parenthesised markers and single-part text", () => {
    expect(splitCqParts("(ক) এক\n(খ) দুই").parts).toHaveLength(2);
    expect(splitCqParts("একটি প্রশ্ন").parts).toHaveLength(0);
  });

  it("uses standard part marks", () => {
    expect(partMarks(4, 1)).toEqual([1, 2, 3, 4]);
    expect(partMarks(3, 1)).toEqual([1, 2, 3]);
    expect(partMarks(2, 1)).toEqual([1, 2]);
    expect(partMarks(3, 9)).toEqual([3, 3, 3]);
    expect(partMarks(3, 10)).toEqual([3.5, 3.5, 3.5]);
  });
});

describe("medhabi MCQ conversion", () => {
  it("reads the correct option and marks optional answers", () => {
    const result = convertMedhabiQuestion(
      item({
        questionType: "বহুনির্বাচনি প্রশ্ন",
        questionText: "লম্ব বোঝাতে কোন চিহ্ন?",
        options: [
          { text: "T", isCorrect: false },
          { text: "||", isCorrect: false },
          { text: "∠", isCorrect: false },
          { text: "⊥", isCorrect: true },
        ],
      }),
      "mcq",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.question.kind).toBe("MCQ");
    expect(result.question.payload).toMatchObject({
      correctIndex: 3,
      options: ["<p>T</p>", "<p>||</p>", "<p>∠</p>", "<p>⊥</p>"],
    });
  });

  it("falls back to mcqSolutionIndex, then -1", () => {
    const fallback = convertMedhabiQuestion(
      item({
        questionType: "বহুনির্বাচনি প্রশ্ন",
        options: [{ text: "ক" }, { text: "খ" }],
        mcqSolutionIndex: 1,
      }),
      "mcq",
    );
    expect(fallback.ok && fallback.question.payload).toMatchObject({
      correctIndex: 1,
    });

    const unanswered = convertMedhabiQuestion(
      item({
        questionType: "বহুনির্বাচনি প্রশ্ন",
        options: [{ text: "ক" }, { text: "খ" }],
        mcqSolutionIndex: 9,
      }),
      "mcq",
    );
    expect(unanswered.ok && unanswered.question.payload).toMatchObject({
      correctIndex: -1,
    });
  });

  it("skips an MCQ with fewer than two usable options", () => {
    const result = convertMedhabiQuestion(
      item({
        questionType: "বহুনির্বাচনি প্রশ্ন",
        options: [{ text: "একমাত্র" }],
      }),
      "mcq",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("malformed");
  });
});

describe("medhabi CQ conversion", () => {
  it("builds stem, parts and answers from markers", () => {
    const result = convertMedhabiQuestion(
      item({
        questionText:
          "উদ্দীপক।\nক. প্রথম?\nখ. দ্বিতীয়?\nগ. তৃতীয়?\nঘ. চতুর্থ?",
        answerText:
          "ক. উত্তর এক।\nখ. উত্তর দুই।\nগ. উত্তর তিন।\nঘ. উত্তর চার।",
        marks: 1,
      }),
      "cq",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.question.kind).toBe("CQ");
    expect(result.question.marks).toBe(10);
    const payload = result.question.payload;
    if (!("parts" in payload)) throw new Error("expected CQ payload");
    expect(payload.stem).toBe("<p>উদ্দীপক।</p>");
    expect(payload.parts.map((part) => part.key)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(payload.parts.map((part) => part.marks)).toEqual([1, 2, 3, 4]);
    expect(payload.parts[2]?.answer).toBe("<p>উত্তর তিন।</p>");
  });

  it("keeps a written question as one-part CQ", () => {
    const result = convertMedhabiQuestion(
      item({
        questionType: "ছোট লিখিত/সংক্ষিপ্ত প্রশ্ন",
        questionText: "তরঙ্গ কাকে বলে?",
        answerText: "তরঙ্গ হলো শক্তির সঞ্চালন।",
      }),
      "written",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const payload = result.question.payload;
    if (!("parts" in payload)) throw new Error("expected CQ payload");
    expect(payload.parts).toHaveLength(1);
    expect(payload.parts[0]).toMatchObject({
      text: "<p>তরঙ্গ কাকে বলে?</p>",
      answer: "<p>তরঙ্গ হলো শক্তির সঞ্চালন।</p>",
    });
    expect(result.question.fallbackType).toBe(true);
  });

  it("can skip written types instead of falling back", () => {
    const result = convertMedhabiQuestion(
      item({ questionType: "ছোট লিখিত/সংক্ষিপ্ত প্রশ্ন" }),
      "written",
      { writtenAsCq: false },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unsupported-type");
  });
});

describe("medhabi image handling", () => {
  it("skips image questions by default and keeps included ones unlisted", () => {
    const base = item({
      questionType: "বহুনির্বাচনি প্রশ্ন",
      hasImage: true,
      options: [{ text: "ক" }, { text: "খ" }],
    });
    const skipped = convertMedhabiQuestion(base, "mcq");
    expect(skipped.ok).toBe(false);
    if (!skipped.ok) expect(skipped.reason).toBe("image");

    const included = convertMedhabiQuestion(base, "mcq", {
      includeImageQuestions: true,
    });
    expect(included.ok).toBe(true);
    if (included.ok) expect(included.question.unlisted).toBe(true);
  });
});

describe("medhabi HTML", () => {
  it("escapes text and keeps line breaks", () => {
    expect(textToHtml("লাইন ১\nলাইন ২")).toBe("<p>লাইন ১<br>লাইন ২</p>");
    expect(textToHtml("a < b & c")).toBe("<p>a &lt; b &amp; c</p>");
  });
});
