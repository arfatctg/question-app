import { describe, expect, it } from "vitest";
import { readDrafts, toExtractedQuestion } from "@/lib/ai/extract";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";
import { isTableCompletionType } from "@/lib/group-kinds";
import {
  isTableCompletionGroup,
  splitGapCellText,
  tableCompletionInstruction,
} from "@/lib/paper-groups";
import type { PaperBuilderItem } from "@/lib/paper-types";
import {
  isCqPayload,
  parseQuestionPayload,
  payloadExcerpt,
  readDraftFromForm,
  romanOptionKey,
  validateQuestionDraft,
  type QuestionDraft,
  type TableCompletion,
} from "@/lib/questions";

const tableType: CurriculumQuestionType = {
  key: "information_transfer",
  label: "Information Transfer",
  labelBn: "Information Transfer",
  instruction: "Information Transfer",
  instructionBn: "Information Transfer",
  shape: "table_completion",
  perItemMarks: 1,
  defaultChoose: 1,
};

const table: TableCompletion = {
  caption: "Neil A. Armstrong",
  columns: ["Event", "Year/Time", "Place", "Achievement"],
  rows: [
    [
      { text: "Was born" },
      { text: "", gap: true },
      { text: "Ohio" },
      { text: "" },
    ],
    [
      { text: "", gap: true },
      { text: "1969" },
      { text: "the Moon" },
      { text: "first person to walk on the Moon" },
    ],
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
  passage: "<p>Neil A. Armstrong was an American astronaut.</p>",
  gapAnswers: ["1930", "joined NASA"],
  tableCompletion: table,
};

describe("table-completion questions", () => {
  it("validates a stemless draft that carries a table", () => {
    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.marks).toBe(5);
    expect(result.payload.tableCompletion?.columns).toEqual(table.columns);
    expect(result.payload.tableCompletion?.rows[0][1]).toEqual({
      text: "",
      gap: true,
    });
    expect(result.payload.tableCompletion?.rows[0][3]).toEqual({ text: "" });
    expect(result.payload.passage).toContain("Armstrong");
    expect(result.payload.gapAnswers).toEqual(["1930", "joined NASA"]);
  });

  it("keeps a blank answer in its gap slot", () => {
    const result = validateQuestionDraft({
      ...draft,
      gapAnswers: ["1930", "", "Ohio", "1969", "the Moon"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.payload.gapAnswers).toEqual([
      "1930",
      "",
      "Ohio",
      "1969",
      "the Moon",
    ]);
  });

  it("drops the unused answer slots after the last gap", () => {
    const result = validateQuestionDraft({
      ...draft,
      gapAnswers: ["1930", "served as a pilot", "1969", "", "", "", "", "", "", ""],
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.payload.gapAnswers).toEqual([
      "1930",
      "served as a pilot",
      "1969",
    ]);
  });

  it("shows the caption (or columns) as the bank excerpt", () => {
    const result = validateQuestionDraft(draft);
    if (!result.ok) throw new Error("draft should validate");
    expect(payloadExcerpt(result.payload)).toBe("Neil A. Armstrong");

    const noCaption = validateQuestionDraft({
      ...draft,
      tableCompletion: { ...table, caption: "" },
    });
    if (!noCaption.ok) throw new Error("draft should validate");
    expect(payloadExcerpt(noCaption.payload)).toContain("Event · Year/Time");
  });

  it("rejects a table with too few columns, no rows or no gap", () => {
    const narrow = validateQuestionDraft({
      ...draft,
      tableCompletion: { columns: ["Only"], rows: [[{ text: "x" }]] },
    });
    expect(narrow.ok).toBe(false);
    if (!narrow.ok) expect(narrow.error).toContain("two columns");

    const empty = validateQuestionDraft({
      ...draft,
      tableCompletion: { columns: ["A", "B"], rows: [] },
    });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("at least one row");

    const ungapped = validateQuestionDraft({
      ...draft,
      tableCompletion: {
        columns: ["A", "B"],
        rows: [[{ text: "x" }, { text: "y" }]],
      },
    });
    expect(ungapped.ok).toBe(false);
    if (!ungapped.ok) expect(ungapped.error).toContain("gap");
  });

  it("survives a payload round trip", () => {
    const result = validateQuestionDraft(draft);
    if (!result.ok || !isCqPayload(result.payload)) {
      throw new Error("draft should validate");
    }
    const parsed = parseQuestionPayload(JSON.parse(JSON.stringify(result.payload)));
    if (!parsed || !isCqPayload(parsed)) throw new Error("expected a CQ payload");
    expect(parsed.tableCompletion).toEqual(result.payload.tableCompletion);
  });

  it("keeps band rows above the header and their spans", () => {
    const banded: TableCompletion = {
      columns: [
        "Who",
        "What",
        "Event/activity",
        "Time",
        "Place",
        "Speciality",
      ],
      topRows: [
        [{ text: "Known as" }, { text: "President of the USA", colSpan: 5 }],
        [
          { text: "Lifespan" },
          { text: "From 1809 to " },
          { text: "", gap: true, colSpan: 4 },
        ],
      ],
      rows: [
        [
          { text: "Abraham Lincoln", colSpan: 2 },
          { text: "President" },
          { text: "1861–1865" },
          { text: "Washington, D.C." },
          { text: "Politics" },
        ],
      ],
    };
    const result = validateQuestionDraft({ ...draft, tableCompletion: banded });
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.payload.tableCompletion?.topRows).toHaveLength(2);
    expect(result.payload.tableCompletion?.topRows?.[0][1]).toEqual({
      text: "President of the USA",
      colSpan: 5,
    });
    expect(result.payload.tableCompletion?.topRows?.[1][2]).toEqual({
      text: "",
      gap: true,
      colSpan: 4,
    });
    expect(result.payload.tableCompletion?.rows[0][0]).toEqual({
      text: "Abraham Lincoln",
      colSpan: 2,
    });
  });

  it("round-trips band rows and spans through the stored payload", () => {
    const result = validateQuestionDraft({
      ...draft,
      tableCompletion: {
        columns: ["Who", "What", "Event/activity"],
        topRows: [
          [{ text: "Known as" }, { text: "President of the USA", colSpan: 2 }],
        ],
        rows: [
          [{ text: "Was born" }, { text: "" }, { text: "", gap: true }],
        ],
      },
    });
    if (!result.ok || !isCqPayload(result.payload)) {
      throw new Error("draft should validate");
    }
    const parsed = parseQuestionPayload(
      JSON.parse(JSON.stringify(result.payload)),
    );
    if (!parsed || !isCqPayload(parsed)) throw new Error("expected a CQ payload");
    expect(parsed.tableCompletion).toEqual(result.payload.tableCompletion);
  });

  it("reads a span grid from the editor's tc_json field", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("stem", "");
    form.set("marks", "5");
    form.set("tc_caption", "Abraham Lincoln");
    form.set(
      "tc_json",
      JSON.stringify({
        columns: ["Who", "What", "Event/activity"],
        topRows: [
          [{ text: "Known as" }, { text: "President of the USA", colSpan: 2 }],
        ],
        rows: [
          [{ text: "Abraham Lincoln", colSpan: 2 }, { text: "", gap: true }],
          [{ text: "Born" }, { text: "" }, { text: "1809" }],
        ],
      }),
    );
    form.set("gap_answer_0", "1861");

    const parsed = readDraftFromForm(form);
    expect(parsed.tableCompletion?.caption).toBe("Abraham Lincoln");
    expect(parsed.tableCompletion?.topRows?.[0][1]).toEqual({
      text: "President of the USA",
      colSpan: 2,
    });
    expect(parsed.tableCompletion?.rows[0][0]).toEqual({
      text: "Abraham Lincoln",
      colSpan: 2,
    });
    expect(parsed.tableCompletion?.rows[0][1]).toEqual({
      text: "",
      gap: true,
    });
    expect(parsed.tableCompletion?.rows[1][1]).toEqual({ text: "" });
    expect(parsed.gapAnswers?.[0]).toBe("1861");
  });

  it("reads the composer's table fields from the form", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("stem", "");
    form.set("passage", draft.passage ?? "");
    form.set("marks", "5");
    form.set("tc_caption", "Neil A. Armstrong");
    form.set("tc_col_count", "2");
    form.set("tc_row_count", "1");
    form.set("tc_col_0", "Event");
    form.set("tc_col_1", "Place");
    form.set("tc_cell_0_0", "Was born");
    form.set("tc_gap_0_1", "on");
    form.set("gap_answer_0", "1930");

    const parsed = readDraftFromForm(form);
    expect(parsed.tableCompletion?.caption).toBe("Neil A. Armstrong");
    expect(parsed.tableCompletion?.columns).toEqual(["Event", "Place"]);
    expect(parsed.tableCompletion?.rows[0][1]).toEqual({ text: "", gap: true });
    expect(parsed.gapAnswers).toHaveLength(10);
    expect(parsed.gapAnswers?.[0]).toBe("1930");
  });

  it("asks the model for a table and answers in reading order", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 1st Paper",
      chapters: [{ id: "unit-10", title: "Unit 10", lessons: ["Lesson 3"] }],
      type: "CQ",
      amount: 2,
      language: "EN",
      webSearch: false,
      questionType: tableType,
    });
    expect(prompt).toContain("Information Transfer");
    expect(prompt).toContain('"tableCompletion"');
    expect(prompt).toContain("reading order");
  });

  it("keeps a generated table and its answers when reading drafts", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: "",
            passage: "Neil A. Armstrong was an American astronaut.",
            tableCompletion: {
              caption: "Neil A. Armstrong",
              columns: ["Event", "Year/Time", "Place", "Achievement"],
              rows: [
                ["Was born", "_", "Ohio", ""],
                ["", "1969", "the Moon", "first person to walk on the Moon"],
              ],
            },
            gapAnswers: ["1930", "joined NASA"],
            parts: [],
            marks: 5,
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    const read = drafts?.[0];
    expect(read?.tableCompletion?.columns).toHaveLength(4);
    expect(read?.tableCompletion?.caption).toBe("Neil A. Armstrong");
    expect(read?.tableCompletion?.rows[0][1]).toEqual({ text: "", gap: true });
    expect(read?.gapAnswers).toEqual(["1930", "joined NASA"]);
    if (!read) return;
    const question = toExtractedQuestion({ id: "q1", draft: read });
    expect(question.valid).toBe(true);
    expect(question.preview).toContain("Neil A. Armstrong");
  });

  it("keeps the spans and band rows the model returns", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            passage: "Abraham Lincoln was the 16th president.",
            tableCompletion: {
              columns: ["Who", "What", "Event/activity"],
              topRows: [
                [
                  { text: "Known as" },
                  { text: "President of the USA", colSpan: 2 },
                ],
              ],
              rows: [
                [{ text: "Was born" }, { text: "" }, { text: "", gap: true }],
              ],
            },
            gapAnswers: ["1861"],
            parts: [],
            marks: 5,
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts?.[0].tableCompletion?.topRows?.[0][1]).toEqual({
      text: "President of the USA",
      colSpan: 2,
    });
    expect(drafts?.[0].tableCompletion?.rows[0][1]).toEqual({ text: "" });
    expect(drafts?.[0].tableCompletion?.rows[0][2]).toEqual({
      text: "",
      gap: true,
    });
  });

  it("drops a table with no gaps instead of failing the draft", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: "A normal written question.",
            tableCompletion: {
              columns: ["A", "B"],
              rows: [["x", "y"]],
            },
            parts: [],
            marks: 1,
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts?.[0].tableCompletion).toBeUndefined();
  });
});

describe("gap labels", () => {
  it("numbers every gap with a roman numeral and never falls back to arabic", () => {
    expect(romanOptionKey(0)).toBe("i");
    expect(romanOptionKey(7)).toBe("viii");
    expect(romanOptionKey(8)).toBe("ix");
    expect(romanOptionKey(9)).toBe("x");
    expect(romanOptionKey(13)).toBe("xiv");
    expect(romanOptionKey(27)).toBe("xxviii");
  });
});

describe("gap cells that carry prose", () => {
  it("splits a cell around its roman-numbered blank", () => {
    expect(
      splitGapCellText(
        "From Southampton in England to i) _____ in the United States",
      ),
    ).toEqual({
      before: "From Southampton in England to ",
      after: " in the United States",
    });
    expect(splitGapCellText("(ii) ______ years")).toEqual({
      before: "",
      after: " years",
    });
    expect(splitGapCellText("no blank here")).toEqual({
      before: "no blank here",
      after: "",
    });
  });

  it("drops the paper's printed number and dotted line instead of printing both", () => {
    expect(splitGapCellText("From 1809 to 1)………")).toEqual({
      before: "From 1809 to ",
      after: "",
    });
    expect(splitGapCellText("(3) ..........")).toEqual({
      before: "",
      after: "",
    });
    expect(splitGapCellText("Born in 1809 ______ and died 1865")).toEqual({
      before: "Born in 1809 ",
      after: " and died 1865",
    });
    expect(splitGapCellText("………")).toEqual({ before: "", after: "" });
    expect(splitGapCellText("Lifespan (ii)")).toEqual({
      before: "Lifespan ",
      after: "",
    });
  });

  it("keeps the prose in a gap cell through validation and the form", () => {
    const result = validateQuestionDraft({
      ...draft,
      tableCompletion: {
        columns: ["Event", "Detail"],
        rows: [[{ text: "Lived" }, { text: "for iii) _____ years", gap: true }]],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.payload.tableCompletion?.rows[0][1]).toEqual({
      text: "for iii) _____ years",
      gap: true,
    });

    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("stem", "");
    form.set("marks", "5");
    form.set("tc_col_count", "2");
    form.set("tc_row_count", "1");
    form.set("tc_col_0", "Event");
    form.set("tc_col_1", "Detail");
    form.set("tc_cell_0_0", "Lived");
    form.set("tc_cell_0_1", "for iii) _____ years");
    form.set("tc_gap_0_1", "on");
    const parsed = readDraftFromForm(form);
    expect(parsed.tableCompletion?.rows[0][1]).toEqual({
      text: "for iii) _____ years",
      gap: true,
    });
  });
});

describe("table-completion registry and paper layout", () => {
  it("recognises the type by shape or by the information_transfer key", () => {
    expect(isTableCompletionType(tableType)).toBe(true);
    expect(
      isTableCompletionType({ key: "information_transfer", shape: "topic" }),
    ).toBe(true);
    expect(isTableCompletionType({ key: "summary", shape: "topic" })).toBe(
      false,
    );
  });

  it("builds the board instruction with and without a caption", () => {
    expect(tableCompletionInstruction("Neil A. Armstrong", false)).toBe(
      "Read the passage on Neil A. Armstrong. Complete the table below with information from the passage.",
    );
    expect(tableCompletionInstruction(undefined, false)).toBe(
      "Read the passage. Complete the table below with information from the passage.",
    );
    expect(tableCompletionInstruction("নিল আর্মস্ট্রং", true)).toContain(
      "সারণিটি তথ্য দিয়ে পূরণ করো",
    );
  });

  it("hides the group heading only when every item is a table", () => {
    const payload = validateQuestionDraft(draft);
    if (!payload.ok) throw new Error("draft should validate");
    const tableItem = {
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

    expect(isTableCompletionGroup([tableItem])).toBe(true);
    expect(isTableCompletionGroup([tableItem, plainItem])).toBe(false);
    expect(isTableCompletionGroup([])).toBe(false);
  });
});
