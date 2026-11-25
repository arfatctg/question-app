import { describe, expect, it } from "vitest";
import { buildGroupPrompt } from "@/lib/ai/generate";
import { readGroupItems } from "@/lib/ai/extract";
import {
  GROUP_KIND_LIST,
  GROUP_KINDS,
  groupKindDef,
  groupItemLabel,
  isGroupKind,
  isGroupShape,
  isPrimaryLevel,
  matchingRightLabel,
  sectionAnswerCount,
  sectionInstruction,
  sectionMarks,
  stableShuffle,
  type GroupPayload,
} from "@/lib/group-kinds";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { parsePaperSnapshot } from "@/lib/paper-types";
import {
  MAX_GROUP_ITEMS,
  isGroupPayload,
  parseQuestionPayload,
} from "@/lib/questions";

function section(overrides: Partial<GroupPayload> = {}): GroupPayload {
  return {
    groupKind: "word_meaning",
    items: [
      { prompt: "আকাশ", answer: "গগন" },
      { prompt: "মিছিল", answer: "শোভাযাত্রা" },
      { prompt: "ধনী", answer: "বিত্তবান" },
    ],
    perItemMarks: 1,
    choose: null,
    ...overrides,
  };
}

describe("isPrimaryLevel", () => {
  it("accepts classes 1 to 5 only", () => {
    for (const level of [1, 2, 3, 4, 5]) expect(isPrimaryLevel(level)).toBe(true);
    for (const level of [0, 6, 7, 10, 12, -1]) expect(isPrimaryLevel(level)).toBe(false);
  });

  it("rejects missing and unusable levels", () => {
    expect(isPrimaryLevel(null)).toBe(false);
    expect(isPrimaryLevel(undefined)).toBe(false);
    expect(isPrimaryLevel(3.5)).toBe(false);
    expect(isPrimaryLevel(Number.NaN)).toBe(false);
  });
});

describe("section registry", () => {
  it("has usable defaults for every kind", () => {
    expect(GROUP_KIND_LIST.length).toBeGreaterThan(0);
    for (const def of GROUP_KIND_LIST) {
      expect(def.key).toBeTruthy();
      expect(def.labelBn.length).toBeGreaterThan(0);
      expect(def.instructionBn.length).toBeGreaterThan(0);
      expect(isGroupShape(def.shape)).toBe(true);
      expect(def.perItemMarks).toBeGreaterThan(0);
      expect(def.defaultChoose).toBeGreaterThanOrEqual(1);
      expect(GROUP_KINDS[def.key]).toBe(def);
    }
  });

  it("looks kinds up safely", () => {
    expect(groupKindDef("word_meaning")?.labelBn).toBe("শব্দার্থ");
    expect(groupKindDef("nope")).toBeNull();
    expect(groupKindDef(null)).toBeNull();
    expect(isGroupKind("matching")).toBe(true);
    expect(isGroupKind("nope")).toBe(false);
  });

  it("labels items with Bengali letters", () => {
    expect(groupItemLabel(0, true)).toBe("ক");
    expect(groupItemLabel(1, true)).toBe("খ");
    expect(groupItemLabel(0, false)).toBe("1");
  });

  it("keys the matching right column apart from the left", () => {
    expect(matchingRightLabel(0, true)).toBe("১");
    expect(matchingRightLabel(4, true)).toBe("৫");
    expect(matchingRightLabel(0, false)).toBe("A");
    expect(matchingRightLabel(4, false)).toBe("E");
  });
});

describe("section marks", () => {
  it("multiplies per-item marks by every item when nothing is optional", () => {
    expect(sectionMarks(section())).toBe(3);
    expect(sectionAnswerCount(section())).toBe(3);
  });

  it("counts only the required answers for a choose-N section", () => {
    expect(sectionMarks(section({ choose: 2 }))).toBe(2);
    expect(sectionAnswerCount(section({ choose: 2 }))).toBe(2);
    expect(sectionMarks(section({ perItemMarks: 2, choose: 5 }))).toBe(10);
  });

  it("names the rule in the instruction", () => {
    expect(sectionInstruction(section(), true)).toBe("নিচের শব্দগুলোর অর্থ লিখ:");
    expect(sectionInstruction(section({ choose: 2 }), true)).toContain("যে কোনো ২টি");
    expect(sectionInstruction(section({ choose: 2 }), false)).toContain("answer any 2");
    expect(sectionInstruction(section({ instruction: "নিজের নির্দেশনা" }), true)).toBe(
      "নিজের নির্দেশনা",
    );
  });
});

describe("GROUP payload parsing", () => {
  it("round-trips a well-formed section", () => {
    const payload = parseQuestionPayload({
      groupKind: "word_meaning",
      items: [
        { prompt: "আকাশ", answer: "গগন" },
        { prompt: "ধনী", answer: "বিত্তবান" },
      ],
      perItemMarks: 1,
      choose: 10,
    });
    expect(payload).not.toBeNull();
    expect(isGroupPayload(payload!)).toBe(true);
    if (!isGroupPayload(payload!)) return;
    expect(payload.items).toHaveLength(2);
    // `choose` is clamped to the items that exist, not to the requested 10.
    expect(payload.choose).toBe(2);
    expect(payload.perItemMarks).toBe(1);
  });

  it("accepts a custom section slug and rejects malformed keys", () => {
    const ok = parseQuestionPayload({
      groupKind: "new_section_2",
      items: [{ prompt: "x" }],
    });
    expect(isGroupPayload(ok!)).toBe(true);
    for (const groupKind of [
      "Bad Key",
      "9lives",
      "-dash",
      "",
      "x".repeat(65),
    ]) {
      expect(
        parseQuestionPayload({ groupKind, items: [{ prompt: "x" }] }),
      ).toBeNull();
    }
    expect(parseQuestionPayload({ groupKind: "word_meaning", items: [] })).toBeNull();
    expect(parseQuestionPayload({ groupKind: "word_meaning", items: [{}] })).toBeNull();
  });

  it("keeps the shape, labels and instruction defaults", () => {
    const payload = parseQuestionPayload({
      groupKind: "custom_pairs",
      shape: "matching",
      label: "Custom matching",
      labelBn: "কাস্টম মিলকরণ",
      defaultInstruction: "Match them:",
      defaultInstructionBn: "মিলাও:",
      items: [{ prompt: "ক", answer: "খ" }],
      perItemMarks: 0.5,
      choose: 5,
    });
    expect(isGroupPayload(payload!)).toBe(true);
    if (!isGroupPayload(payload!)) return;
    expect(payload.shape).toBe("matching");
    expect(payload.label).toBe("Custom matching");
    expect(payload.labelBn).toBe("কাস্টম মিলকরণ");
    expect(payload.defaultInstruction).toBe("Match them:");
    expect(payload.defaultInstructionBn).toBe("মিলাও:");
    expect(payload.perItemMarks).toBe(0.5);
    // `choose` is clamped to the single item that exists.
    expect(payload.choose).toBe(1);
  });

  it("keeps a known layout and drops anything else", () => {
    for (const layout of ["block", "inline"] as const) {
      const payload = parseQuestionPayload({
        groupKind: "word_meaning",
        items: [{ prompt: "আকাশ", answer: "গগন" }],
        layout,
      });
      expect(isGroupPayload(payload!)).toBe(true);
      if (!isGroupPayload(payload!)) return;
      expect(payload.layout).toBe(layout);
    }

    const junk = parseQuestionPayload({
      groupKind: "word_meaning",
      items: [{ prompt: "আকাশ", answer: "গগন" }],
      layout: "sideways",
    });
    expect(isGroupPayload(junk!)).toBe(true);
    if (!isGroupPayload(junk!)) return;
    expect(junk.layout).toBeUndefined();
  });

  it("prints the payload's own instruction defaults", () => {
    expect(
      sectionInstruction(section({ defaultInstructionBn: "মিলাও:" }), true),
    ).toBe("মিলাও:");
    expect(
      sectionInstruction(section({ defaultInstruction: "Match them:" }), false),
    ).toBe("Match them:");
    // A custom kind with only a Bangla default has no English text to print.
    expect(
      sectionInstruction(
        {
          ...section(),
          groupKind: "custom_pairs",
          defaultInstructionBn: "মিলাও:",
        },
        false,
      ),
    ).toBe("Answer the following:");
  });

  it("sorts the payload into the right branch", () => {
    expect(isGroupPayload(parseQuestionPayload({ stem: "x", options: ["a", "b"], correctIndex: 0 })!)).toBe(false);
    expect(isGroupPayload(parseQuestionPayload(section())!)).toBe(true);
  });

  it("caps a runaway item list", () => {
    const items = Array.from({ length: MAX_GROUP_ITEMS + 20 }, (_, index) => ({
      prompt: `শব্দ ${index}`,
    }));
    const payload = parseQuestionPayload({ groupKind: "word_meaning", items });
    expect(isGroupPayload(payload!)).toBe(true);
    if (isGroupPayload(payload!)) expect(payload.items).toHaveLength(MAX_GROUP_ITEMS);
  });
});

describe("GROUP fingerprints and snapshots", () => {
  it("fingerprints the kind and prompts, ignoring answers", () => {
    const a = buildFingerprint("GROUP", section());
    const b = buildFingerprint(
      "GROUP",
      section({
        items: [
          { prompt: "আকাশ" },
          { prompt: "মিছিল", answer: "অন্য উত্তর" },
          { prompt: "ধনী" },
        ],
      }),
    );
    expect(a).toBeTruthy();
    expect(a).toBe(b);
    expect(buildFingerprint("GROUP", section({ groupKind: "matching" }))).not.toBe(a);
  });

  it("parses a GROUP paper snapshot", () => {
    const snapshot = parsePaperSnapshot({
      questionId: "q1",
      type: "GROUP",
      language: "BN",
      marks: 3,
      payload: section(),
      fingerprint: "abc",
      source: "Paper builder",
      version: 1,
      classId: "c1",
      subjectId: "s1",
      classSubjectId: "cs1",
      institutionId: "i1",
      createdById: "u1",
      capturedAt: new Date(0).toISOString(),
    });
    expect(snapshot?.type).toBe("GROUP");
    expect(isGroupPayload(snapshot!.payload)).toBe(true);
  });

  it("still rejects an unknown question type", () => {
    expect(
      parsePaperSnapshot({
        questionId: "q1",
        type: "ESSAY",
        payload: section(),
        classId: "c1",
        subjectId: "s1",
        classSubjectId: "cs1",
      }),
    ).toBeNull();
  });
});

describe("buildGroupPrompt", () => {
  it("names the class, subject, section and avoid list", () => {
    const prompt = buildGroupPrompt({
      groupKind: "word_meaning",
      className: "৩",
      classNameBn: "তৃতীয়",
      subjectName: "বাংলা",
      subjectNameBn: "বাংলা",
      count: 5,
      language: "BN",
      avoid: ["আকাশ", "ধনী"],
    });
    expect(prompt).toContain("শব্দার্থ");
    expect(prompt).toContain("Class ৩");
    expect(prompt).toContain("বাংলা");
    expect(prompt).toContain("1. আকাশ");
    expect(prompt).toContain("2. ধনী");
    expect(prompt).toContain("exactly 5 items");
  });

  it("returns nothing for an unknown kind", () => {
    expect(
      buildGroupPrompt({
        groupKind: "nope",
        className: "১",
        classNameBn: "প্রথম",
        subjectName: "বাংলা",
        subjectNameBn: "বাংলা",
        count: 3,
        language: "BN",
      }),
    ).toBe("");
  });
});

describe("readGroupItems", () => {
  const kind = groupKindDef("word_meaning")!;

  it("reads a wrapped list and strips numbering and duplicates", () => {
    const items = readGroupItems(
      {
        items: [
          { prompt: "১. আকাশ", answer: "গগন" },
          { prompt: "আকাশ", answer: "গগন" },
          { question: "ধনী", meaning: "বিত্তবান" },
          "not an item",
        ],
      },
      kind,
      10,
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ prompt: "আকাশ", answer: "গগন" });
    expect(items[1]).toEqual({ prompt: "ধনী", answer: "বিত্তবান" });
  });

  it("caps to the requested count", () => {
    const items = readGroupItems(
      { items: Array.from({ length: 12 }, (_, index) => ({ prompt: `শব্দ ${index}` })) },
      kind,
      5,
    );
    expect(items).toHaveLength(5);
  });

  it("keeps four options and a valid correct index for MCQ sections", () => {
    const mcq = groupKindDef("mcq")!;
    const items = readGroupItems(
      {
        items: [
          {
            prompt: "‘আকাশ’ শব্দের অর্থ কী?",
            options: ["গগন", "পাতা", "নদী"],
            correctIndex: 2,
          },
        ],
      },
      mcq,
      5,
    );
    expect(items[0].options).toEqual(["গগন", "পাতা", "নদী"]);
    expect(items[0].correctIndex).toBe(2);
  });

  it("returns an empty list for unusable output", () => {
    expect(readGroupItems(null, kind, 5)).toEqual([]);
    expect(readGroupItems({ items: [] }, kind, 5)).toEqual([]);
    expect(readGroupItems({ items: [{ prompt: "  " }] }, kind, 5)).toEqual([]);
  });
});

describe("stableShuffle", () => {
  it("is deterministic for the same seed and keeps every item", () => {
    const list = ["a", "b", "c", "d", "e", "f"];
    const first = stableShuffle(list, "question-1");
    expect(stableShuffle(list, "question-1")).toEqual(first);
    expect([...first].sort()).toEqual([...list].sort());
  });
});
