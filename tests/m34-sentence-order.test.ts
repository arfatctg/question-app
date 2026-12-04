import { describe, expect, it } from "vitest";
import { readDrafts, toExtractedQuestion } from "@/lib/ai/extract";
import { buildCurriculumPrompt, uniqueDrafts } from "@/lib/ai/generate";
import type { CurriculumQuestionType } from "@/lib/generation-request";
import { isSentenceOrderType } from "@/lib/group-kinds";
import {
  gapFillMarksFormula,
  isSentenceOrderGroup,
  sentenceOrderAnswer,
  sentenceOrderFromStory,
  sentenceOrderInstruction,
  sentenceOrderLabel,
  sentenceOrderSequence,
} from "@/lib/paper-groups";
import type { PaperBuilderItem } from "@/lib/paper-types";
import {
  isCqPayload,
  parseQuestionPayload,
  payloadExcerpt,
  readDraftFromForm,
  validateQuestionDraft,
  type QuestionDraft,
  type SentenceOrder,
} from "@/lib/questions";

const sentenceOrderType: CurriculumQuestionType = {
  key: "rearrange_sentences",
  label: "Rearranging sentences",
  labelBn: "বাক্য সাজানো (গল্পের ক্রম)",
  instruction:
    "Put the following parts of the story in correct order to make the whole story. Only the corresponding numbers of the sentences need to be written.",
  instructionBn:
    "নিচের অংশগুলো সঠিক ক্রমে সাজিয়ে সম্পূর্ণ গল্প তৈরি করো। শুধু বাক্যগুলোর ক্রমিক নম্বর লিখতে হবে।",
  shape: "topic",
  perItemMarks: 1,
  defaultChoose: 1,
};

const story = [
  "Napoleon, the King of France, was a great hero.",
  "He won many battles and conquered many countries of Europe.",
  "One day, he was walking along the seashore.",
  "Suddenly, he noticed a wonderful thing.",
  "An English boy was making a small boat.",
  "The boy was brought before him.",
  "The king asked him why he was making such a small boat.",
  "The boy said, I shall cross the sea and go to my country.",
];

// The paper prints the sentences in this order; positions[i] is sentence i's
// true place in the story.
const order: SentenceOrder = {
  sentences: [
    story[6],
    story[0],
    story[2],
    story[1],
    story[7],
    story[3],
    story[4],
    story[5],
  ],
  positions: [7, 1, 3, 2, 8, 4, 6, 5],
};

const draft: QuestionDraft = {
  type: "CQ",
  language: "EN",
  stem: "",
  options: [],
  correctIndex: 0,
  explanation: "",
  parts: [],
  marks: 8,
  source: "",
  sentenceOrder: order,
};

describe("story-sentence ordering questions", () => {
  it("validates a stemless draft that carries a story", () => {
    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.marks).toBe(8);
    expect(result.payload.sentenceOrder).toEqual(order);
    expect(result.payload.parts).toEqual([]);
  });

  it("rejects too few sentences and a story already in order", () => {
    const few = validateQuestionDraft({
      ...draft,
      sentenceOrder: { sentences: ["One.", "Two."], positions: [2, 1] },
    });
    expect(few.ok).toBe(false);
    if (!few.ok) expect(few.error).toContain("at least");

    const identity = validateQuestionDraft({
      ...draft,
      sentenceOrder: {
        sentences: ["One.", "Two.", "Three."],
        positions: [1, 2, 3],
      },
    });
    expect(identity.ok).toBe(false);
    if (!identity.ok) expect(identity.error).toContain("already in the correct order");
  });

  it("rejects a duplicate or out-of-range position", () => {
    const duplicate = validateQuestionDraft({
      ...draft,
      sentenceOrder: {
        sentences: ["One.", "Two.", "Three."],
        positions: [1, 2, 2],
      },
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error).toContain("different position");

    const outOfRange = validateQuestionDraft({
      ...draft,
      sentenceOrder: {
        sentences: ["One.", "Two.", "Three."],
        positions: [1, 2, 4],
      },
    });
    expect(outOfRange.ok).toBe(false);
  });

  it("drops blank sentences without shifting their positions", () => {
    const result = validateQuestionDraft({
      ...draft,
      sentenceOrder: {
        sentences: ["One.", "", "Two.", "Three."],
        positions: [3, 4, 1, 2],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !isCqPayload(result.payload)) return;
    expect(result.payload.sentenceOrder).toEqual({
      sentences: ["One.", "Two.", "Three."],
      positions: [3, 1, 2],
    });
  });

  it("survives a payload round trip", () => {
    const result = validateQuestionDraft(draft);
    if (!result.ok || !isCqPayload(result.payload)) {
      throw new Error("draft should validate");
    }
    const parsed = parseQuestionPayload(JSON.parse(JSON.stringify(result.payload)));
    if (!parsed || !isCqPayload(parsed)) throw new Error("expected a CQ payload");
    expect(parsed.sentenceOrder).toEqual(result.payload.sentenceOrder);
  });

  it("shows the first printed sentence as the bank excerpt", () => {
    const result = validateQuestionDraft(draft);
    if (!result.ok) throw new Error("draft should validate");
    expect(payloadExcerpt(result.payload)).toBe(order.sentences[0]);
  });

  it("reads the composer's sentence rows from the form", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("stem", "");
    form.set("marks", "3");
    form.set("so_present", "1");
    form.set("so_count", "3");
    form.set("so_sentence_0", "One.");
    form.set("so_pos_0", "3");
    form.set("so_sentence_1", "Two.");
    form.set("so_pos_1", "1");
    form.set("so_sentence_2", "Three.");
    form.set("so_pos_2", "2");

    const parsed = readDraftFromForm(form);
    expect(parsed.sentenceOrder).toEqual({
      sentences: ["One.", "Two.", "Three."],
      positions: [3, 1, 2],
    });
    expect(validateQuestionDraft(parsed).ok).toBe(true);
  });

  it("drops a blank form row and its position", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("language", "EN");
    form.set("so_present", "1");
    form.set("so_count", "4");
    form.set("so_sentence_0", "One.");
    form.set("so_pos_0", "2");
    form.set("so_sentence_1", "");
    form.set("so_pos_1", "3");
    form.set("so_sentence_2", "Two.");
    form.set("so_pos_2", "1");
    form.set("so_sentence_3", "Three.");
    form.set("so_pos_3", "4");

    expect(readDraftFromForm(form).sentenceOrder).toEqual({
      sentences: ["One.", "Two.", "Three."],
      positions: [2, 1, 4],
    });
  });

  it("asks the model for eight sentences in story order", () => {
    const prompt = buildCurriculumPrompt({
      className: "Nine",
      subjectName: "English 1st Paper",
      chapters: [{ id: "unit-1", title: "Unit 1" }],
      type: "CQ",
      amount: 2,
      language: "EN",
      webSearch: false,
      questionType: sentenceOrderType,
    });
    expect(prompt).toContain("বাক্য সাজানো (গল্পের ক্রম)");
    expect(prompt).toContain('"sentenceOrder"');
    expect(prompt).toContain("exactly eight");
    expect(prompt).toContain("correct story order");
  });

  it("keeps a generated story, scrambles it and previews it", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: "",
            sentenceOrder: { sentences: story },
            parts: [],
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    const read = drafts?.[0];
    expect(read?.sentenceOrder?.sentences).toHaveLength(8);
    expect([...(read?.sentenceOrder?.positions ?? [])].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(read?.sentenceOrder?.positions).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // The model omitted marks, so the sentence count supplies them.
    expect(read?.marks).toBe(8);
    if (!read) return;
    const question = toExtractedQuestion({ id: "q1", draft: read });
    expect(question.valid).toBe(true);
    expect(question.preview).toBe(read.sentenceOrder?.sentences[0]);
  });

  it("drops a story with fewer than three sentences without failing the draft", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            language: "EN",
            stem: "A normal written question.",
            sentenceOrder: { sentences: ["One.", "Two."] },
            parts: [],
            marks: 1,
          },
        ],
      }),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts?.[0].sentenceOrder).toBeUndefined();
  });

  it("keeps two generated stories with different sentences apart", () => {
    const kept = uniqueDrafts([
      { ...draft, source: "one" },
      { ...draft, source: "two" },
      {
        ...draft,
        sentenceOrder: { ...order, sentences: order.sentences.slice(1) },
      },
    ]);
    expect(kept).toHaveLength(2);
  });
});

describe("sentence order layout", () => {
  it("labels sentences (a), (b), … in print order", () => {
    expect(sentenceOrderLabel(0)).toBe("(a)");
    expect(sentenceOrderLabel(7)).toBe("(h)");
  });

  it("derives the answer as the printed letters in story order", () => {
    expect(sentenceOrderSequence(order.positions)).toEqual([
      "b", "d", "c", "f", "h", "g", "a", "e",
    ]);
    expect(sentenceOrderAnswer(order.positions)).toBe("b d c f h g a e");
  });

  it("builds a deterministic scramble that is never the story order", () => {
    const first = sentenceOrderFromStory(story);
    const second = sentenceOrderFromStory(story);
    expect(second).toEqual(first);
    expect([...first.positions].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(first.positions).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(first.sentences)).toEqual(new Set(story));
  });

  it("prints the board instruction in both languages", () => {
    expect(sentenceOrderInstruction(false)).toBe(
      "Put the following parts of the story in correct order to make the whole story. Only the corresponding numbers of the sentences need to be written.",
    );
    expect(sentenceOrderInstruction(true)).toContain("সঠিক ক্রমে সাজিয়ে");
  });

  it("prints the 1×8=8 mark line", () => {
    expect(gapFillMarksFormula(8, 8)).toBe("1×8=8");
  });

  it("recognises the type only by the rearrange_sentences key", () => {
    expect(isSentenceOrderType(sentenceOrderType)).toBe(true);
    expect(
      isSentenceOrderType({ key: "rearrange_sentences", shape: "topic" }),
    ).toBe(true);
    // The word-level rearrange type of classes 1–5 keeps its own layout.
    expect(isSentenceOrderType({ key: "rearrange", shape: "pair" })).toBe(false);
    expect(isSentenceOrderType(null)).toBe(false);
  });

  it("hides the group heading only when every item is a story", () => {
    const payload = validateQuestionDraft(draft);
    if (!payload.ok) throw new Error("draft should validate");
    const storyItem = {
      questionId: "q1",
      marks: 8,
      snapshot: {
        questionId: "q1",
        type: "CQ",
        language: "EN",
        marks: 8,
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

    expect(isSentenceOrderGroup([storyItem])).toBe(true);
    expect(isSentenceOrderGroup([storyItem, plainItem])).toBe(false);
    expect(isSentenceOrderGroup([])).toBe(false);
  });
});
