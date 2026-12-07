import { describe, expect, it } from "vitest";
import { readDrafts } from "@/lib/ai/extract";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";
import {
  matchingCompleteRows,
  partsOfSentencesColumns,
  partsOfSentencesInstruction,
} from "@/lib/paper-groups";
import {
  isCqPayload,
  readDraftFromForm,
  validateQuestionDraft,
  type QuestionDraft,
} from "@/lib/questions";

const partsType: CurriculumQuestionType = {
  key: "parts_of_sentences",
  label: "Parts of Sentences",
  labelBn: "বাক্যের অংশ",
  instruction:
    "Make five sentences using parts of sentences from each column of the table below.",
  instructionBn: "নিচের ছকে প্রতিটি কলাম থেকে অংশ নিয়ে পাঁচটি বাক্য তৈরি কর।",
  shape: "matching",
  perItemMarks: 1,
  defaultChoose: 1,
};

const rows = [
  ["The Padma", "is", "the largest river in Bangladesh"],
  ["Dhaka", "was founded", "in the seventeenth century"],
  ["The Sundarbans", "is famous for", "its mangrove forests"],
  ["Cox's Bazar", "has", "the longest natural sea beach in the world"],
  ["The Buriganga", "flows", "beside the old city of Dhaka"],
  ["Sonargaon", "", ""],
  ["", "was rebuilt", ""],
];

const draft: QuestionDraft = {
  type: "CQ",
  language: "EN",
  stem: "",
  options: [],
  correctIndex: -1,
  explanation: "",
  parts: [],
  marks: 5,
  source: "",
  matchingColumns: { rows },
  questionTypeKey: "parts_of_sentences",
};

describe("parts of sentences", () => {
  it("accepts rows that leave distractor cells blank", () => {
    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.marks).toBe(5);
    const kept = result.payload.matchingColumns?.rows ?? [];
    expect(kept).toHaveLength(7);
    expect(kept[5]).toEqual(["Sonargaon", "", ""]);
    expect(kept[6]).toEqual(["", "was rebuilt", ""]);
  });

  it("rejects a table with no complete row", () => {
    const result = validateQuestionDraft({
      ...draft,
      matchingColumns: {
        rows: [
          ["The Padma", "", ""],
          ["", "is", ""],
        ],
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("part in every column");
  });

  it("keeps the plain matching rule for other types", () => {
    const result = validateQuestionDraft({ ...draft, questionTypeKey: undefined });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("part in every column");
  });

  it("gives each column its own list, with later columns shuffled", () => {
    const columns = partsOfSentencesColumns(rows);
    expect(columns.map((column) => column.entries.length)).toEqual([6, 6, 5]);
    expect(columns[0].entries.map((entry) => entry.text)).toEqual([
      "The Padma",
      "Dhaka",
      "The Sundarbans",
      "Cox's Bazar",
      "The Buriganga",
      "Sonargaon",
    ]);
    const authored = rows.map((row, rowIndex) =>
      row.map((cell) => (cell.trim() ? rowIndex : -1)),
    );
    columns.forEach((column, columnIndex) => {
      const present = authored
        .map((row) => row[columnIndex])
        .filter((row) => row >= 0);
      const order = column.entries.map((entry) => entry.row);
      expect([...order].sort((a, b) => a - b)).toEqual(present);
      if (columnIndex > 0) {
        order.forEach((row, position) => expect(row).not.toBe(present[position]));
      } else {
        expect(order).toEqual(present);
      }
    });
  });

  it("counts only the complete rows as answers", () => {
    expect(matchingCompleteRows(rows)).toHaveLength(5);
    expect(partsOfSentencesInstruction(5, false)).toBe(
      "Make 5 sentences using parts of sentences from each column of the table below.",
    );
    expect(partsOfSentencesInstruction(5, true)).toContain("৫টি বাক্য");
  });

  it("reads the ragged grid from the composer's form", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("questionTypeKey", "parts_of_sentences");
    form.set("mc_present", "1");
    form.set("mc_col_count", "3");
    form.set("mc_row_count", String(rows.length));
    rows.forEach((row, rowIndex) =>
      row.forEach((cell, columnIndex) =>
        form.set(`mc_cell_${rowIndex}_${columnIndex}`, cell),
      ),
    );
    const parsed = readDraftFromForm(form);
    expect(parsed.questionTypeKey).toBe("parts_of_sentences");
    expect(validateQuestionDraft(parsed).ok).toBe(true);
  });

  it("asks the model for five sentences plus blank-cell distractors", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 2nd Paper",
      chapters: [{ id: "grammar", title: "Grammar", lessons: ["Parts of sentences"] }],
      type: "CQ",
      amount: 1,
      language: "EN",
      webSearch: false,
      questionType: partsType,
    });
    expect(prompt).toContain("parts of sentences");
    expect(prompt).toContain("exactly seven rows");
    expect(prompt).toContain("distractor");
    expect(prompt).toContain('"matchingColumns"');
    expect(prompt).toContain('["Sonargaon","",""]');
  });

  it("keeps blank cells when reading a generated draft", () => {
    const drafts = readDrafts(
      JSON.stringify({ questions: [{ ...draft, matchingColumns: { rows } }] }),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts?.[0].matchingColumns?.rows[5]).toEqual(["Sonargaon", "", ""]);
  });
});
