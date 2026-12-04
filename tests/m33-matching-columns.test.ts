import { describe, expect, it } from "vitest";
import { readDrafts, toExtractedQuestion } from "@/lib/ai/extract";
import { buildCurriculumPrompt, uniqueDrafts } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";
import { isMatchingColumnsType } from "@/lib/group-kinds";
import {
  isMatchingColumnsGroup,
  matchingColumnHeadings,
  matchingColumnLabel,
  matchingColumnOrder,
  matchingColumnSentence,
  matchingColumnsInstruction,
} from "@/lib/paper-groups";
import type { PaperBuilderItem } from "@/lib/paper-types";
import {
  isCqPayload,
  parseQuestionPayload,
  payloadExcerpt,
  readDraftFromForm,
  validateQuestionDraft,
  type MatchingColumns,
  type QuestionDraft,
} from "@/lib/questions";

const matchingType: CurriculumQuestionType = {
  key: "matching_columns",
  label: "Matching (columns)",
  labelBn: "মিলকরণ (কলাম)",
  instruction:
    "Match the parts of sentences given in columns 'A', 'B' and 'C' to write five complete sentences.",
  instructionBn:
    "কলাম 'ক', 'খ' ও 'গ'-এর অংশগুলো মিলিয়ে পাঁচটি সম্পূর্ণ বাক্য লেখ।",
  shape: "matching",
  perItemMarks: 1,
  defaultChoose: 1,
};

const matching: MatchingColumns = {
  rows: [
    ["The Padma", "is", "the largest river in Bangladesh"],
    ["Dhaka", "was founded", "in the seventeenth century"],
    ["The Sundarbans", "is famous for", "its mangrove forests"],
    ["Cox's Bazar", "has", "the longest natural sea beach in the world"],
    ["The Buriganga", "flows", "beside the old city of Dhaka"],
  ],
};

const draft: QuestionDraft = {
  type: "CQ",
  language: "EN",
  stem: "",
  options: [],
  correctIndex: 0,
  explanation: "",
  parts: [],
  marks: 5,
  source: "",
  matchingColumns: matching,
};

describe("three-column matching questions", () => {
  it("validates a stemless draft that carries a matching grid", () => {
    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.marks).toBe(5);
    expect(result.payload.matchingColumns?.rows).toEqual(matching.rows);
    expect(result.payload.parts).toEqual([]);
  });

  it("rejects an empty grid and a row missing a column", () => {
    const empty = validateQuestionDraft({
      ...draft,
      matchingColumns: { rows: [] },
    });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("at least one row");

    const short = validateQuestionDraft({
      ...draft,
      matchingColumns: { rows: [["Only the opening", "", "and the ending"]] },
    });
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.error).toContain("part in every column");

    const single = validateQuestionDraft({
      ...draft,
      matchingColumns: { rows: [["Only one part"]] },
    });
    expect(single.ok).toBe(false);
    if (!single.ok) expect(single.error).toContain("at least two parts");
  });

  it("drops blank rows and pads short ones", () => {
    const result = validateQuestionDraft({
      ...draft,
      matchingColumns: {
        rows: [["A", "B", "C"], ["", "", ""], ["Only", "two"]],
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      // The short row is padded with an empty cell, so it fails the every-column rule.
      expect(result.error).toContain("part in every column");
    }
  });

  it("validates and round-trips a wider grid", () => {
    const result = validateQuestionDraft({
      ...draft,
      matchingColumns: {
        rows: [
          ["In 1971", "the war", "ended", "with victory"],
          ["Dhaka", "stands", "on the Buriganga", "in Bangladesh"],
        ],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.payload.matchingColumns?.rows[0]).toHaveLength(4);
    const parsed = parseQuestionPayload(JSON.parse(JSON.stringify(result.payload)));
    if (!parsed || !isCqPayload(parsed)) throw new Error("expected a CQ payload");
    expect(parsed.matchingColumns).toEqual(result.payload.matchingColumns);
  });

  it("rejects a grid wider than the print limit", () => {
    const result = validateQuestionDraft({
      ...draft,
      matchingColumns: {
        rows: [["a", "b", "c", "d", "e", "f", "g"]],
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("at most 6 columns");
  });

  it("shows the first row as the bank excerpt", () => {
    const result = validateQuestionDraft(draft);
    if (!result.ok) throw new Error("draft should validate");
    expect(payloadExcerpt(result.payload)).toBe(
      "The Padma is the largest river in Bangladesh",
    );
  });

  it("survives a payload round trip", () => {
    const result = validateQuestionDraft(draft);
    if (!result.ok || !isCqPayload(result.payload)) {
      throw new Error("draft should validate");
    }
    const parsed = parseQuestionPayload(JSON.parse(JSON.stringify(result.payload)));
    if (!parsed || !isCqPayload(parsed)) throw new Error("expected a CQ payload");
    expect(parsed.matchingColumns).toEqual(result.payload.matchingColumns);
  });

  it("reads the composer's grid fields from the form", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("stem", "");
    form.set("marks", "5");
    form.set("mc_present", "1");
    form.set("mc_row_count", "2");
    form.set("mc_cell_0_0", "The Padma");
    form.set("mc_cell_0_1", "is");
    form.set("mc_cell_0_2", "the largest river in Bangladesh");
    form.set("mc_cell_1_0", "Dhaka");
    form.set("mc_cell_1_1", "was founded");
    form.set("mc_cell_1_2", "in the seventeenth century");

    const parsed = readDraftFromForm(form);
    expect(parsed.matchingColumns?.rows).toEqual(matching.rows.slice(0, 2));

    const validated = validateQuestionDraft(parsed);
    expect(validated.ok).toBe(true);
  });

  it("reads the composer's added columns from the form", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("stem", "");
    form.set("marks", "5");
    form.set("mc_present", "1");
    form.set("mc_col_count", "4");
    form.set("mc_row_count", "1");
    form.set("mc_cell_0_0", "In 1971");
    form.set("mc_cell_0_1", "the war");
    form.set("mc_cell_0_2", "ended");
    form.set("mc_cell_0_3", "with victory");

    const parsed = readDraftFromForm(form);
    expect(parsed.matchingColumns?.rows).toEqual([
      ["In 1971", "the war", "ended", "with victory"],
    ]);
    expect(validateQuestionDraft(parsed).ok).toBe(true);
  });

  it("asks the model for five three-part rows", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 1st Paper",
      chapters: [{ id: "unit-1", title: "Unit 1" }],
      type: "CQ",
      amount: 2,
      language: "EN",
      webSearch: false,
      questionType: matchingType,
    });
    expect(prompt).toContain("মিলকরণ (কলাম)");
    expect(prompt).toContain('"matchingColumns"');
    expect(prompt).toContain("exactly five rows");
    expect(prompt).toContain("exactly three strings");
  });

  it("keeps a generated grid and previews it when reading drafts", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: "",
            matchingColumns: { rows: matching.rows },
            parts: [],
            marks: 5,
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    const read = drafts?.[0];
    expect(read?.matchingColumns?.rows).toHaveLength(5);
    expect(read?.matchingColumns?.rows[0][1]).toBe("is");
    if (!read) return;
    const question = toExtractedQuestion({ id: "q1", draft: read });
    expect(question.valid).toBe(true);
    expect(question.preview).toContain("The Padma is");
  });

  it("drops a grid with no complete row instead of failing the draft", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: "A normal written question.",
            matchingColumns: { rows: [["only one part"]] },
            parts: [],
            marks: 1,
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts?.[0].matchingColumns).toBeUndefined();
  });

  it("keeps two generated grids with different rows apart", () => {
    const kept = uniqueDrafts([
      { ...draft, source: "one" },
      { ...draft, source: "two" },
      { ...draft, matchingColumns: { rows: matching.rows.slice(1) } },
    ]);
    expect(kept).toHaveLength(2);
  });
});

describe("matching grid layout", () => {
  it("labels column A (a) and columns B and C (i)", () => {
    expect(matchingColumnLabel(0, 0)).toBe("(a)");
    expect(matchingColumnLabel(0, 4)).toBe("(e)");
    expect(matchingColumnLabel(1, 0)).toBe("(i)");
    expect(matchingColumnLabel(2, 2)).toBe("(iii)");
  });

  it("joins parts with a space and keeps punctuation attached", () => {
    expect(matchingColumnSentence(["The Padma", "is", "long"])).toBe(
      "The Padma is long",
    );
    expect(
      matchingColumnSentence(["In 1971", "the war ended", "."]),
    ).toBe("In 1971 the war ended.");
    expect(matchingColumnSentence(["Dhaka", "", "is the capital"])).toBe(
      "Dhaka is the capital",
    );
  });

  it("orders B and C differently from row order and stays stable", () => {
    for (const column of [1, 2] as const) {
      const order = matchingColumnOrder(matching.rows, column);
      expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
      expect(order).not.toEqual([0, 1, 2, 3, 4]);
      expect(matchingColumnOrder(matching.rows, column)).toEqual(order);
    }
  });

  it("shuffles every column after the first", () => {
    const rows = [
      ["A1", "B1", "C1", "D1"],
      ["A2", "B2", "C2", "D2"],
      ["A3", "B3", "C3", "D3"],
    ];
    for (const column of [1, 2, 3]) {
      const order = matchingColumnOrder(rows, column);
      expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2]);
      expect(order).not.toEqual([0, 1, 2]);
      order.forEach((source, index) => expect(source).not.toBe(index));
    }
  });

  it("never prints a row beside its own B or C part", () => {
    const cases = [
      matching.rows,
      [["A", "B", "C"]],
      [
        ["Same", "B", "C"],
        ["Same", "B", "C"],
      ],
      [["One", "B", "C"], ["Two", "B", "C"], ["Three", "B", "C"]],
    ];
    for (const rows of cases.filter((entry) => entry.length > 1)) {
      for (const column of [1, 2] as const) {
        const order = matchingColumnOrder(rows, column);
        order.forEach((source, index) => expect(source).not.toBe(index));
      }
    }
    // One row has nothing to swap with, so it keeps its place.
    expect(matchingColumnOrder([["A", "B", "C"]], 1)).toEqual([0]);
  });

  it("builds the board instruction and headings in both languages", () => {
    expect(matchingColumnsInstruction(5, 3, false)).toBe(
      "Match the parts of sentences given in columns 'A', 'B' and 'C' to write 5 complete sentences.",
    );
    expect(matchingColumnsInstruction(0, 2, true)).toBe(
      "কলাম 'ক' ও 'খ'-এর অংশগুলো মিলিয়ে ৫টি সম্পূর্ণ বাক্য লেখ।",
    );
    expect(matchingColumnsInstruction(4, 4, false)).toBe(
      "Match the parts of sentences given in columns 'A', 'B', 'C' and 'D' to write 4 complete sentences.",
    );
    expect(matchingColumnHeadings(false, 3)).toEqual([
      "Column A",
      "Column B",
      "Column C",
    ]);
    expect(matchingColumnHeadings(true, 3)).toEqual([
      "কলাম ক",
      "কলাম খ",
      "কলাম গ",
    ]);
    expect(matchingColumnHeadings(false, 4)).toEqual([
      "Column A",
      "Column B",
      "Column C",
      "Column D",
    ]);
    expect(matchingColumnHeadings(true, 4)[3]).toBe("কলাম ঘ");
  });

  it("recognises the type only by the matching_columns key", () => {
    expect(isMatchingColumnsType(matchingType)).toBe(true);
    expect(
      isMatchingColumnsType({ key: "matching_columns", shape: "matching" }),
    ).toBe(true);
    // The two-column matching type of classes 2–9 keeps its own layout.
    expect(isMatchingColumnsType({ key: "matching", shape: "matching" })).toBe(
      false,
    );
    expect(isMatchingColumnsType(null)).toBe(false);
  });

  it("hides the group heading only when every item is a matching grid", () => {
    const payload = validateQuestionDraft(draft);
    if (!payload.ok) throw new Error("draft should validate");
    const matchingItem = {
      questionId: "q1",
      marks: 5,
      snapshot: {
        questionId: "q1",
        type: "CQ",
        language: "EN",
        marks: 5,
        payload: payload.payload,
      },
    } as unknown as PaperBuilderItem;
    const plainItem = {
      questionId: "q2",
      marks: 10,
      snapshot: {
        questionId: "q2",
        type: "CQ",
        language: "EN",
        marks: 10,
        payload: { stem: "A creative question.", parts: [] },
      },
    } as unknown as PaperBuilderItem;

    expect(isMatchingColumnsGroup([matchingItem])).toBe(true);
    expect(isMatchingColumnsGroup([matchingItem, plainItem])).toBe(false);
    expect(isMatchingColumnsGroup([])).toBe(false);
  });
});
