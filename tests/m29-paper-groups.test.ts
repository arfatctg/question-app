import { describe, expect, it } from "vitest";
import {
  effectivePaperMarks,
  flattenGroups,
  gapFillInstruction,
  gapFillMarksFormula,
  groupEffectiveMarks,
  groupHeading,
  groupMarksFormula,
  groupMetaLine,
  groupNumbering,
  groupPaperItems,
  groupPickNote,
  groupedSubLabel,
  isGapFillGroup,
  isGroupBlock,
  isGroupedGroup,
  isPartGroup,
  isPassageGroup,
  isPunctuationGroup,
  MCQ_TYPE_LABEL,
  newPartGroupKey,
  paperGroupKey,
  partPlacements,
  partsBefore,
  resolveTypeLabel,
} from "@/lib/paper-groups";
import {
  parseGroupSections,
  parsePaperSectionRows,
  parsePaperSnapshot,
  parseVersionSnapshot,
  type PaperBuilderItem,
  type PaperGroupSection,
  type PaperQuestionSnapshot,
} from "@/lib/paper-types";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import type { CqPayload, McqPayload } from "@/lib/questions";

function cq(stem: string): CqPayload {
  return {
    stem,
    parts: [
      { key: "a", text: "জ্ঞানমূলক", marks: 1, answer: "উত্তর" },
      { key: "b", text: "অনুধাবনমূলক", marks: 2, answer: "উত্তর" },
      { key: "c", text: "প্রয়োগমূলক", marks: 3, answer: "উত্তর" },
    ],
  };
}

function mcq(stem: string): McqPayload {
  return {
    stem,
    options: ["ক", "খ", "গ", "ঘ"],
    correctIndex: 0,
    explanation: "",
  };
}

function snapshot(
  questionId: string,
  overrides: Partial<PaperQuestionSnapshot> = {},
): PaperQuestionSnapshot {
  return {
    questionId,
    type: "CQ",
    language: "BN",
    marks: 10,
    payload: cq(questionId),
    questionTypeKey: null,
    sourceType: null,
    fingerprint: null,
    source: null,
    version: 1,
    classId: "c1",
    subjectId: "s1",
    classSubjectId: "cs1",
    chapterId: null,
    lessonId: null,
    institutionId: null,
    createdById: null,
    capturedAt: new Date(0).toISOString(),
    ...overrides,
  };
}

function item(
  questionId: string,
  overrides: Partial<PaperQuestionSnapshot> = {},
): PaperBuilderItem {
  return {
    questionId,
    marks: overrides.marks ?? 10,
    snapshot: snapshot(questionId, overrides),
  };
}

const types = [
  { key: "srijonshil", label: "Creative", labelBn: "সৃজনশীল" },
  { key: "bohunirbachoni", label: "MCQ", labelBn: "বহুনির্বাচনী" },
];

describe("paperGroupKey", () => {
  it("prefers the registry key, then the imported name, then the type", () => {
    expect(
      paperGroupKey(snapshot("q1", { questionTypeKey: "srijonshil" })),
    ).toBe("srijonshil");
    expect(
      paperGroupKey(
        snapshot("q1", { questionTypeKey: "  ", sourceType: "সৃজনশীল" }),
      ),
    ).toBe("সৃজনশীল");
    expect(paperGroupKey(snapshot("q1"))).toBe("CQ");
  });

  it("gives every GROUP row its own block", () => {
    const key = paperGroupKey(
      snapshot("q1", { type: "GROUP", questionTypeKey: "srijonshil" }),
    );
    expect(key).toBe("group:q1");
    expect(isGroupBlock(key)).toBe(true);
  });
});

describe("resolveTypeLabel", () => {
  it("uses the registry, then the imported name, then the type", () => {
    expect(
      resolveTypeLabel(snapshot("q1", { questionTypeKey: "bohunirbachoni" }), types),
    ).toEqual({ label: MCQ_TYPE_LABEL, labelBn: MCQ_TYPE_LABEL });
    expect(
      resolveTypeLabel(snapshot("q1", { sourceType: "সংক্ষিপ্ত প্রশ্ন" }), types),
    ).toEqual({ label: "সংক্ষিপ্ত প্রশ্ন", labelBn: "সংক্ষিপ্ত প্রশ্ন" });
    expect(resolveTypeLabel(snapshot("q1"))).toEqual({
      label: "Creative questions",
      labelBn: "সৃজনশীল প্রশ্ন",
    });
  });

  it("names the shared MCQ type bilingually in every paper", () => {
    expect(MCQ_TYPE_LABEL).toBe("MCQ/বহুনির্বাচনি প্রশ্ন");
    expect(
      resolveTypeLabel(snapshot("q1", { questionTypeKey: "bohunirbachoni" })),
    ).toEqual({ label: MCQ_TYPE_LABEL, labelBn: MCQ_TYPE_LABEL });
    expect(
      resolveTypeLabel(
        snapshot("q1", { questionTypeKey: "bohunirbachoni" }),
        [
          {
            key: "bohunirbachoni",
            label: "Multiple choice",
            labelBn: "বহুনির্বাচনি প্রশ্ন",
          },
        ],
      ),
    ).toEqual({ label: MCQ_TYPE_LABEL, labelBn: MCQ_TYPE_LABEL });
  });

  it("leaves other MCQ-shaped types with their own names", () => {
    expect(
      resolveTypeLabel(snapshot("q1", { type: "MCQ", questionTypeKey: "tick_smaller" }), [
        { key: "tick_smaller", label: "Tick the smaller", labelBn: "ছোটটি টিক দাও" },
      ]),
    ).toEqual({ label: "Tick the smaller", labelBn: "ছোটটি টিক দাও" });
  });

  it("does not show the storage type as a label", () => {
    expect(resolveTypeLabel(snapshot("q1", { sourceType: "CQ" }))).toEqual({
      label: "Creative questions",
      labelBn: "সৃজনশীল প্রশ্ন",
    });
    expect(resolveTypeLabel(snapshot("q1", { type: "MCQ", sourceType: "MCQ" }))).toEqual({
      label: "Multiple choice",
      labelBn: "বহুনির্বাচনি প্রশ্ন",
    });
  });
});

describe("groupPaperItems", () => {
  it("buckets by type in first-appearance order and keeps inner order", () => {
    const groups = groupPaperItems([
      item("a", { questionTypeKey: "srijonshil" }),
      item("b", { questionTypeKey: "bohunirbachoni" }),
      item("c", { questionTypeKey: "srijonshil" }),
    ]);
    expect(groups.map((group) => group.key)).toEqual([
      "srijonshil",
      "bohunirbachoni",
    ]);
    expect(groups[0].items.map((entry) => entry.questionId)).toEqual(["a", "c"]);
    expect(groups[0].labelBn).toBe("সৃজনশীল প্রশ্ন");
  });

  it("lets saved sections set order and titles and drops empty ones", () => {
    const saved: PaperGroupSection[] = [
      { key: "bohunirbachoni", title: "বহুনির্বাচনী অংশ", label: "MCQ", labelBn: "বহুনির্বাচনী" },
      { key: "missing", title: "খালি", label: "Empty", labelBn: "খালি" },
      { key: "srijonshil", title: "", label: "Creative", labelBn: "সৃজনশীল" },
    ];
    const groups = groupPaperItems(
      [
        item("a", { questionTypeKey: "srijonshil" }),
        item("b", { questionTypeKey: "bohunirbachoni" }),
      ],
      saved,
      types,
    );
    expect(groups.map((group) => group.key)).toEqual([
      "bohunirbachoni",
      "srijonshil",
    ]);
    expect(groups[0].title).toBe("বহুনির্বাচনী অংশ");
    expect(groups[1].title).toBe("");
  });

  it("appends a group the saved list does not know where its first question sits", () => {
    const groups = groupPaperItems(
      [
        item("a", { questionTypeKey: "short_written" }),
        item("b", { questionTypeKey: "srijonshil" }),
      ],
      [{ key: "srijonshil", title: "সৃজনশীল" }],
      types,
    );
    expect(groups.map((group) => group.key)).toEqual([
      "srijonshil",
      "short_written",
    ]);
  });

  it("round-trips through flattenGroups", () => {
    const items = [
      item("a", { questionTypeKey: "srijonshil" }),
      item("b", { questionTypeKey: "bohunirbachoni" }),
      item("c", { questionTypeKey: "srijonshil" }),
    ];
    const { items: flat, sections } = flattenGroups(
      groupPaperItems(items, [{ key: "bohunirbachoni", title: "MCQ" }], types),
    );
    expect(flat.map((entry) => entry.questionId)).toEqual(["b", "a", "c"]);
    expect(sections.map((section) => section.key)).toEqual([
      "bohunirbachoni",
      "srijonshil",
    ]);
    expect(sections[0].title).toBe("MCQ");
  });

  it("names a heading from the teacher's title or the type's name", () => {
    expect(groupHeading({ title: "নিজের শিরোনাম", label: "CQ", labelBn: "সৃজনশীল" }, true)).toBe(
      "নিজের শিরোনাম",
    );
    expect(groupHeading({ title: "  ", label: "CQ", labelBn: "সৃজনশীল" }, true)).toBe(
      "সৃজনশীল",
    );
    expect(groupHeading({ title: "", label: "CQ", labelBn: "সৃজনশীল" }, false)).toBe(
      "CQ",
    );
  });
});

describe("group settings", () => {
  it("carries choose, instruction and hideTitle from the saved section", () => {
    const groups = groupPaperItems(
      [item("a", { questionTypeKey: "srijonshil" }), item("b", { questionTypeKey: "srijonshil" })],
      [
        {
          key: "srijonshil",
          title: "সৃজনশীল",
          choose: 1,
          instruction: "যেকোনো একটি",
          hideTitle: true,
          hideMarks: true,
        },
      ],
    );
    expect(groups[0].choose).toBe(1);
    expect(groups[0].instruction).toBe("যেকোনো একটি");
    expect(groups[0].hideTitle).toBe(true);
    expect(groups[0].hideMarks).toBe(true);
  });

  it("defaults a group without saved settings", () => {
    const groups = groupPaperItems([item("a", { questionTypeKey: "srijonshil" })]);
    expect(groups[0].choose).toBeNull();
    expect(groups[0].instruction).toBe("");
    expect(groups[0].hideTitle).toBe(false);
    expect(groups[0].hideMarks).toBe(false);
  });

  it("round-trips the settings through flattenGroups", () => {
    const groups = groupPaperItems(
      [item("a", { questionTypeKey: "srijonshil" })],
      [{ key: "srijonshil", title: "", choose: 1, instruction: "নোট" }],
    );
    const { sections } = flattenGroups(groups);
    expect(sections[0]).toEqual({
      key: "srijonshil",
      title: "",
      label: "Creative questions",
      labelBn: "সৃজনশীল প্রশ্ন",
      choose: 1,
      instruction: "নোট",
    });
    const plain = flattenGroups(groupPaperItems([item("a")])).sections;
    expect(plain[0]).toEqual({
      key: "CQ",
      title: "",
      label: "Creative questions",
      labelBn: "সৃজনশীল প্রশ্ন",
    });
  });

  it("counts only the required answers in the group and paper totals", () => {
    const groups = groupPaperItems([
      { ...item("a", { questionTypeKey: "srijonshil" }), marks: 10 },
      { ...item("b", { questionTypeKey: "srijonshil" }), marks: 5 },
      { ...item("c", { questionTypeKey: "bohunirbachoni" }), marks: 1 },
    ], [
      { key: "srijonshil", title: "", choose: 1 },
      { key: "bohunirbachoni", title: "" },
    ]);
    expect(groupEffectiveMarks(groups[0])).toBe(10);
    expect(groupEffectiveMarks(groups[1])).toBe(1);
    expect(effectivePaperMarks(groups)).toBe(11);
  });

  it("treats a choose at or above the item count as all", () => {
    const group = { items: [{ marks: 4 }, { marks: 6 }], choose: 5 };
    expect(groupEffectiveMarks(group)).toBe(10);
    expect(groupEffectiveMarks({ ...group, choose: 2 })).toBe(10);
    expect(groupEffectiveMarks({ ...group, choose: null })).toBe(10);
  });

  it("writes the instruction and the answer-any note", () => {
    const group = { choose: 1, instruction: "", items: [item("a"), item("b")] };
    expect(groupMetaLine({ ...group, choose: null }, true, toBengaliDigits)).toBe("");
    expect(groupMetaLine(group, true, toBengaliDigits)).toBe("(যে কোনো ১টি)");
    expect(groupMetaLine(group, false)).toBe("(answer any 1)");
    expect(groupMetaLine({ ...group, choose: 2 }, false)).toBe("");
    expect(
      groupMetaLine(
        { ...group, instruction: "সব প্রশ্নের উত্তর দাও" },
        true,
        toBengaliDigits,
      ),
    ).toBe("সব প্রশ্নের উত্তর দাও (যে কোনো ১টি)");
  });

  it("returns the answer-any note on its own for a shown title", () => {
    const group = { choose: 1, instruction: "", items: [item("a"), item("b")] };
    expect(groupPickNote(group, false)).toBe("(answer any 1)");
    expect(groupPickNote(group, true, toBengaliDigits)).toBe("(যে কোনো ১টি)");
    expect(groupPickNote({ ...group, choose: null }, false)).toBe("");
    expect(groupPickNote({ ...group, choose: 2 }, false)).toBe("");
  });
});

describe("group display", () => {
  it("marks only saved grouped groups as grouped, never a group block", () => {
    const [group] = groupPaperItems(
      [item("a", { questionTypeKey: "srijonshil" })],
      [{ key: "srijonshil", title: "", display: "grouped" }],
    );
    expect(group.display).toBe("grouped");
    expect(isGroupedGroup(group)).toBe(true);
    expect(isGroupedGroup({ ...group, display: "list" })).toBe(false);
    expect(isGroupedGroup({ key: "group:x", display: "grouped" })).toBe(false);
  });

  it("round-trips the display through flattenGroups", () => {
    const groups = groupPaperItems(
      [item("a", { questionTypeKey: "srijonshil" })],
      [{ key: "srijonshil", title: "", display: "grouped" }],
    );
    expect(flattenGroups(groups).sections[0].display).toBe("grouped");
    expect(
      flattenGroups(groupPaperItems([item("a")])).sections[0].display,
    ).toBeUndefined();
  });

  it("round-trips the hidden-marks setting only when it is on", () => {
    const groups = groupPaperItems(
      [item("a", { questionTypeKey: "srijonshil" })],
      [{ key: "srijonshil", title: "", hideMarks: true }],
    );
    expect(flattenGroups(groups).sections[0].hideMarks).toBe(true);
    expect(
      flattenGroups(groupPaperItems([item("a")])).sections[0].hideMarks,
    ).toBeUndefined();
  });

  it("numbers grouped items as sub questions and keeps the flat numbering", () => {
    const groups = groupPaperItems(
      [
        item("a", { questionTypeKey: "srijonshil" }),
        item("b", { questionTypeKey: "srijonshil" }),
        item("c", { questionTypeKey: "bohunirbachoni" }),
        item("d", { questionTypeKey: "bohunirbachoni" }),
      ],
      [
        { key: "srijonshil", title: "", display: "grouped" },
        { key: "bohunirbachoni", title: "" },
      ],
    );
    const numbering = groupNumbering(groups, true);
    expect(numbering.group.get("srijonshil")).toBe(1);
    expect(numbering.sub.get("a")).toBe("ক");
    expect(numbering.sub.get("b")).toBe("খ");
    expect(numbering.question.get("c")).toBe(2);
    expect(numbering.question.get("d")).toBe(3);
    expect(groupedSubLabel(3, false)).toBe("d");
  });

  it("writes a marks formula only when the counted items share a mark", () => {
    const uniform = {
      items: [{ marks: 10 }, { marks: 10 }, { marks: 10 }],
      choose: 1,
    };
    expect(groupMarksFormula(uniform)).toBe("10×1=10");
    expect(groupMarksFormula({ ...uniform, choose: null })).toBe("10×3=30");
    expect(groupMarksFormula(uniform, toBengaliDigits)).toBe("১০×১=১০");
    expect(
      groupMarksFormula({ items: [{ marks: 10 }, { marks: 5 }], choose: null }),
    ).toBe("15");
    expect(groupMarksFormula({ items: [], choose: null })).toBe("");
  });
});

describe("part dividers", () => {
  it("recognises part keys and mints usable ones", () => {
    expect(isPartGroup("part:p1")).toBe(true);
    expect(isPartGroup("part")).toBe(false);
    expect(isPartGroup("srijonshil")).toBe(false);
    const key = newPartGroupKey();
    expect(/^part:[A-Za-z0-9_-]+$/.test(key)).toBe(true);
  });

  it("keeps an empty part in place without numbering or marks", () => {
    const groups = groupPaperItems(
      [
        item("a", { questionTypeKey: "srijonshil" }),
        item("b", { questionTypeKey: "bohunirbachoni" }),
      ],
      [
        {
          key: "part:p1",
          title: "Part A : Reading (30 Marks)",
          partAlign: "center",
        },
        { key: "srijonshil", title: "" },
        {
          key: "part:p2",
          title: "Part B : Writing (30 Marks)",
          partBackground: false,
          partAlign: "right",
        },
        { key: "bohunirbachoni", title: "" },
      ],
    );
    expect(groups.map((group) => group.key)).toEqual([
      "part:p1",
      "srijonshil",
      "part:p2",
      "bohunirbachoni",
    ]);
    expect(groups[0]).toMatchObject({
      title: "Part A : Reading (30 Marks)",
      label: "Part",
      labelBn: "অংশ",
      partAlign: "center",
      items: [],
    });
    expect(groups[2].partBackground).toBe(false);
    expect(groups[2].partAlign).toBe("right");
    expect(effectivePaperMarks(groups)).toBe(20);
    const numbering = groupNumbering(groups, false);
    expect(numbering.question.get("a")).toBe(1);
    expect(numbering.question.get("b")).toBe(2);
  });

  it("round-trips part settings through flattenGroups", () => {
    const groups = groupPaperItems(
      [item("a", { questionTypeKey: "srijonshil" })],
      [
        { key: "part:p1", title: "Part A", partAlign: "center" },
        { key: "srijonshil", title: "" },
        { key: "part:p2", title: "Part B", partBackground: false },
      ],
    );
    expect(flattenGroups(groups).sections).toEqual([
      { key: "part:p1", title: "Part A", label: "Part", labelBn: "অংশ", partAlign: "center" },
      { key: "srijonshil", title: "", label: "Creative questions", labelBn: "সৃজনশীল প্রশ্ন" },
      { key: "part:p2", title: "Part B", label: "Part", labelBn: "অংশ", partBackground: false },
    ]);
  });

  it("reads part settings from saved rows and version snapshots", () => {
    expect(
      parsePaperSectionRows([
        {
          title: "Part B",
          payload: { typeKey: "part:p1", partBackground: false, partBold: false, partAlign: "right" },
        },
        {
          title: "Part C",
          payload: { typeKey: "part:p2", partBackground: "no", partBold: "no", partAlign: "middle" },
        },
      ]),
    ).toEqual([
      { key: "part:p1", title: "Part B", partBackground: false, partBold: false, partAlign: "right" },
      { key: "part:p2", title: "Part C" },
    ]);
    expect(
      parseGroupSections([
        {
          key: "part:p1",
          title: "Part A",
          label: "Part",
          labelBn: "অংশ",
          partBackground: false,
          partBold: false,
          partAlign: "center",
        },
      ]),
    ).toEqual([
      {
        key: "part:p1",
        title: "Part A",
        label: "Part",
        labelBn: "অংশ",
        partBackground: false,
        partBold: false,
        partAlign: "center",
      },
    ]);
  });

  it("keeps an anchored part among a group's questions", () => {
    const groups = groupPaperItems(
      [
        item("a", { questionTypeKey: "srijonshil" }),
        item("b", { questionTypeKey: "srijonshil" }),
      ],
      [
        {
          key: "part:p1",
          title: "Part A",
          anchorQuestionId: "b",
        },
        { key: "srijonshil", title: "" },
      ],
    );
    expect(groups[0]).toMatchObject({
      key: "part:p1",
      anchorQuestionId: "b",
    });
    expect(flattenGroups(groups).sections[0]).toMatchObject({
      key: "part:p1",
      anchorQuestionId: "b",
    });

    const placements = partPlacements(groups);
    expect(placements.get("part:p1")).toEqual({
      partKey: "part:p1",
      groupKey: "srijonshil",
      beforeQuestionId: "b",
    });
    expect(partsBefore(groups, placements, "srijonshil", "b")).toEqual([
      expect.objectContaining({ key: "part:p1" }),
    ]);
    expect(partsBefore(groups, placements, "srijonshil", "a")).toEqual([]);
  });

  it("ignores an anchor whose question left the paper", () => {
    const groups = groupPaperItems(
      [item("a", { questionTypeKey: "srijonshil" })],
      [
        { key: "part:p1", title: "Part A", anchorQuestionId: "gone" },
        { key: "srijonshil", title: "" },
      ],
    );
    const placements = partPlacements(groups);
    expect(placements.size).toBe(0);
    expect(partsBefore(groups, placements, "srijonshil", "a")).toEqual([]);
  });

  it("reads the anchor from saved rows and snapshots", () => {
    expect(
      parsePaperSectionRows([
        {
          title: "Part A",
          payload: { typeKey: "part:p1", anchorQuestionId: "q9" },
        },
        {
          title: "Part B",
          payload: { typeKey: "part:p2", anchorQuestionId: "x".repeat(81) },
        },
        {
          title: "Part C",
          payload: { typeKey: "part:p3", anchorQuestionId: "  " },
        },
      ]),
    ).toEqual([
      { key: "part:p1", title: "Part A", anchorQuestionId: "q9" },
      { key: "part:p2", title: "Part B" },
      { key: "part:p3", title: "Part C" },
    ]);
    expect(
      parseGroupSections([
        {
          key: "part:p1",
          title: "Part A",
          label: "Part",
          labelBn: "অংশ",
          anchorQuestionId: "q9",
        },
      ]),
    ).toEqual([
      {
        key: "part:p1",
        title: "Part A",
        label: "Part",
        labelBn: "অংশ",
        anchorQuestionId: "q9",
      },
    ]);
  });
});

describe("gap fill groups", () => {
  it("recognises the boxed gap-fill type key", () => {
    expect(isGapFillGroup("gap_fill_passage")).toBe(true);
    expect(isGapFillGroup(" Gap_Fill_Passage ")).toBe(true);
    expect(isGapFillGroup("gap_fill_words")).toBe(true);
    expect(isGapFillGroup(" Gap_Fill_Words ")).toBe(true);
    expect(isGapFillGroup("right_form_of_verbs_box")).toBe(true);
    expect(isGapFillGroup(" Right_Form_Of_Verbs_Box ")).toBe(true);
    expect(isGapFillGroup("suffix_prefix")).toBe(true);
    expect(isGapFillGroup(" Suffix_Prefix ")).toBe(true);
    expect(isGapFillGroup("preposition")).toBe(true);
    expect(isGapFillGroup(" Preposition ")).toBe(true);
    expect(isGapFillGroup("connectors")).toBe(true);
    expect(isGapFillGroup(" Connectors ")).toBe(true);
    expect(isGapFillGroup("srijonshil")).toBe(false);
    expect(isGapFillGroup("seen_passage")).toBe(false);
  });

  it("prints the word-box instruction for the 2nd-paper type", () => {
    expect(gapFillInstruction("gap_fill_words", false)).toContain(
      "words from the box",
    );
    expect(gapFillInstruction(" Gap_Fill_Words ", false)).toContain(
      "words from the box",
    );
    expect(gapFillInstruction("gap_fill_passage", false)).toContain(
      "Read the following text",
    );
    expect(gapFillInstruction("gap_fill_words", true)).toContain("বাক্স থেকে");
  });

  it("prints the verb-box instruction for the right-form type", () => {
    expect(gapFillInstruction("right_form_of_verbs_box", false)).toContain(
      "right form of the verbs",
    );
    expect(
      gapFillInstruction(" Right_Form_Of_Verbs_Box ", false),
    ).toContain("right form of the verbs");
    expect(gapFillInstruction("right_form_of_verbs_box", true)).toContain(
      "ক্রিয়াগুলোর",
    );
  });

  it("prints the suffix/prefix board instruction for its type", () => {
    expect(gapFillInstruction("suffix_prefix", false)).toBe(
      "Complete the text adding suffixes, prefixes or the both with the root words given in the parenthesis.",
    );
    expect(gapFillInstruction(" Suffix_Prefix ", false)).toContain(
      "root words given in the parenthesis",
    );
    expect(gapFillInstruction("suffix_prefix", true)).toContain("suffix");
  });

  it("prints the preposition board instruction for its type", () => {
    expect(gapFillInstruction("preposition", false)).toBe(
      "Complete the text with suitable prepositions.",
    );
    expect(gapFillInstruction(" Preposition ", false)).toContain(
      "suitable prepositions",
    );
    expect(gapFillInstruction("preposition", true)).toContain("preposition");
  });

  it("prints the connectors board instruction for its type", () => {
    expect(gapFillInstruction("connectors", false)).toBe(
      "Complete the passage using suitable connectors.",
    );
    expect(gapFillInstruction(" Connectors ", false)).toContain(
      "suitable connectors",
    );
    expect(gapFillInstruction("connectors", true)).toContain("connector");
  });

  it("prints the punctuation board instruction for its type", () => {
    expect(gapFillInstruction("punctuation", false)).toBe(
      "Use capitals and punctuation marks where necessary in the following text.",
    );
    expect(gapFillInstruction(" Punctuation ", false)).toContain(
      "capitals and punctuation marks",
    );
    expect(gapFillInstruction("punctuation", true)).toContain("বিরাম চিহ্ন");
  });

  it("keeps the punctuation type out of the gap-fill group", () => {
    expect(isPunctuationGroup("punctuation")).toBe(true);
    expect(isPunctuationGroup(" Punctuation ")).toBe(true);
    expect(isPunctuationGroup("preposition")).toBe(false);
    expect(isGapFillGroup("punctuation")).toBe(false);
  });

  it("prints the per-gap mark formula", () => {
    expect(gapFillMarksFormula(5, 5)).toBe("1×5=5");
    expect(gapFillMarksFormula(5, 0)).toBe("1×5=5");
    expect(gapFillMarksFormula(5, 5, toBengaliDigits)).toBe("১×৫=৫");
    expect(gapFillMarksFormula(6, 5)).toBe("6");
    expect(gapFillMarksFormula(null, 5)).toBe("");
    expect(gapFillMarksFormula(0, 5)).toBe("");
  });
});

describe("passage groups", () => {
  it("recognises Seen and Unseen passage type keys", () => {
    expect(isPassageGroup("seen_passage")).toBe(true);
    expect(isPassageGroup("unseen_passage")).toBe(true);
    expect(isPassageGroup(" Seen Passage ")).toBe(true);
    expect(isPassageGroup("srijonshil")).toBe(false);
  });

  it("prints no number, no formula and adds no marks", () => {
    const groups = groupPaperItems(
      [
        item("p", { questionTypeKey: "seen_passage", payload: cq("") }),
        item("a", { questionTypeKey: "srijonshil" }),
        item("b", { questionTypeKey: "srijonshil" }),
      ],
      [
        { key: "seen_passage", title: "" },
        { key: "srijonshil", title: "", display: "grouped" },
      ],
    );
    expect(groupEffectiveMarks(groups[0])).toBe(0);
    expect(groupMarksFormula(groups[0])).toBe("");
    expect(effectivePaperMarks(groups)).toBe(20);

    const numbering = groupNumbering(groups, true);
    expect(numbering.question.has("p")).toBe(false);
    expect(numbering.group.get("srijonshil")).toBe(1);
    expect(numbering.sub.get("a")).toBe("ক");
  });
});

describe("section settings parsers", () => {
  it("reads settings from PaperSection rows and skips keys it cannot use", () => {
    expect(
      parsePaperSectionRows([
        {
          title: "ক",
          payload: {
            typeKey: " srijonshil ",
            choose: 2.7,
            instruction: "  নোট  ",
            hideTitle: true,
            hideMarks: true,
            display: "grouped",
          },
        },
        { title: "খ", payload: {} },
        { title: "গ", payload: null },
      ]),
    ).toEqual([
      {
        key: "srijonshil",
        title: "ক",
        choose: 2,
        instruction: "নোট",
        hideTitle: true,
        hideMarks: true,
        display: "grouped",
      },
    ]);
  });

  it("ignores invalid values and clamps long instructions", () => {
    expect(
      parsePaperSectionRows([
        { title: "", payload: { typeKey: "x", choose: 0, instruction: "   " } },
        {
          title: "",
          payload: {
            typeKey: "y",
            choose: -3,
            hideTitle: "yes",
            hideMarks: "yes",
            display: "columns",
          },
        },
      ]),
    ).toEqual([
      { key: "x", title: "" },
      { key: "y", title: "" },
    ]);
  });

  it("parses settings in version snapshots and leaves old groups plain", () => {
    const sections = parseGroupSections([
      { key: "srijonshil", title: "", label: "C", labelBn: "সৃজনশীল", choose: 1 },
      { key: "bohunirbachoni", title: "", label: "M", labelBn: "বহুনির্বাচনী" },
    ]);
    expect(sections?.[0]).toEqual({
      key: "srijonshil",
      title: "",
      label: "C",
      labelBn: "সৃজনশীল",
      choose: 1,
    });
    expect(sections?.[1]).toEqual({
      key: "bohunirbachoni",
      title: "",
      label: "M",
      labelBn: "বহুনির্বাচনী",
    });
  });
});

describe("snapshot parsers", () => {
  it("reads the type keys and fills them with null for old snapshots", () => {
    const base = {
      questionId: "q1",
      type: "MCQ",
      language: "BN",
      marks: 1,
      payload: mcq("প্রশ্ন"),
      classId: "c1",
      subjectId: "s1",
      classSubjectId: "cs1",
    };
    expect(parsePaperSnapshot(base)?.questionTypeKey).toBeNull();
    expect(parsePaperSnapshot(base)?.sourceType).toBeNull();
    const parsed = parsePaperSnapshot({
      ...base,
      questionTypeKey: "bohunirbachoni",
      sourceType: "বহুনির্বাচনী",
    });
    expect(parsed?.questionTypeKey).toBe("bohunirbachoni");
    expect(parsed?.sourceType).toBe("বহুনির্বাচনী");
  });

  it("keeps working when a version snapshot has no sections", () => {
    const parsed = parseVersionSnapshot({
      paper: { title: "Paper", totalMarks: 10 },
      items: [item("a")],
    });
    expect(parsed?.sections).toBeUndefined();
  });

  it("parses saved version sections and skips invalid or duplicate keys", () => {
    const parsed = parseVersionSnapshot({
      paper: { title: "Paper", totalMarks: 10 },
      items: [item("a")],
      sections: [
        { key: "srijonshil", title: "ক", label: "Creative", labelBn: "সৃজনশীল" },
        { key: "srijonshil", title: "দ্বিতীয়", label: "Creative", labelBn: "সৃজনশীল" },
        { key: "", title: "খালি", label: "Empty", labelBn: "খালি" },
        { key: "bohunirbachoni", title: "", label: "MCQ", labelBn: "বহুনির্বাচনী" },
      ],
    });
    expect(parsed?.sections).toEqual([
      { key: "srijonshil", title: "ক", label: "Creative", labelBn: "সৃজনশীল" },
      { key: "bohunirbachoni", title: "", label: "MCQ", labelBn: "বহুনির্বাচনী" },
    ]);
  });
});
