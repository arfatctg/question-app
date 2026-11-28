import { describe, expect, it } from "vitest";
import type { GroupKindDef } from "@/lib/group-kinds";
import { readGroupItems } from "@/lib/ai/extract";
import {
  buildPrimaryScanPrompt,
  derivePrimaryScanStatus,
  mergePrimaryScanSections,
  readPrimaryScanSections,
  type PrimaryScanPage,
} from "@/lib/ai/primary-scan";

const wordMeaning: GroupKindDef = {
  key: "word_meaning",
  label: "Word meaning",
  labelBn: "শব্দার্থ",
  instruction: "Write the meaning of the following words:",
  instructionBn: "নিচের শব্দগুলোর অর্থ লিখ:",
  shape: "pair",
  perItemMarks: 1,
  defaultChoose: 0,
};

const multipleChoice: GroupKindDef = {
  key: "mcq",
  label: "Multiple choice",
  labelBn: "বহুনির্বাচনী",
  instruction: "Choose the correct answer.",
  instructionBn: "সঠিক উত্তরটি বাছাই কর:",
  shape: "mcq",
  perItemMarks: 1,
  defaultChoose: 0,
};

const types = [wordMeaning, multipleChoice];

function page(overrides: Partial<PrimaryScanPage>): PrimaryScanPage {
  return {
    index: 0,
    fileName: "page.png",
    mimeType: "image/png",
    status: "queued",
    ...overrides,
  };
}

describe("buildPrimaryScanPrompt", () => {
  it("offers every allowed kind and refuses to invent answers", () => {
    const prompt = buildPrimaryScanPrompt(types);
    expect(prompt).toContain('"word_meaning"');
    expect(prompt).toContain('"mcq"');
    expect(prompt).toContain("শব্দার্থ");
    expect(prompt).toContain("Never invent, complete or guess an answer");
    expect(prompt).toContain('"correctIndex"');
    expect(prompt).toContain("Otherwise set it to -1");
  });

  it("asks for one item per printed word and no instruction in the prompt", () => {
    const prompt = buildPrimaryScanPrompt(types);
    expect(prompt).toContain("One item per printed item");
    expect(prompt).toContain("split the run into separate items");
    expect(prompt).toContain("Never put the section instruction");
    expect(prompt).toContain("(যেকোনো ৫টি)");
    expect(prompt).toContain("Never join two printed items into one prompt");
  });
});

describe("readPrimaryScanSections", () => {
  it("maps sections by key and by printed label", () => {
    const sections = readPrimaryScanSections(
      {
        sections: [
          { groupKind: "word_meaning", items: [{ prompt: "বই", answer: "Book" }] },
          { groupKind: "Multiple choice", items: [{ prompt: "১+১ = ?" }] },
        ],
      },
      types,
    );
    expect(sections.map((section) => section.groupKind)).toEqual([
      "word_meaning",
      "mcq",
    ]);
  });

  it("reads fenced JSON and keeps an unknown section unplaced", () => {
    const reply = [
      "Here is what I found:",
      "```json",
      JSON.stringify({
        sections: [
          { groupKind: "unknown_kind", items: [{ prompt: "অচেনা" }] },
        ],
      }),
      "```",
    ].join("\n");
    const sections = readPrimaryScanSections(reply, types);
    expect(sections).toHaveLength(1);
    expect(sections[0].groupKind).toBe("");
    expect(sections[0].items[0].prompt).toBe("অচেনা");
  });

  it("keeps an MCQ unmarked when the paper printed no answer", () => {
    const sections = readPrimaryScanSections(
      {
        sections: [
          {
            groupKind: "mcq",
            items: [{ prompt: "১+১ = ?", options: ["১", "২", "৩", "৪"] }],
          },
        ],
      },
      types,
    );
    const item = sections[0].items[0];
    expect(item.options).toEqual(["১", "২", "৩", "৪"]);
    expect("correctIndex" in item).toBe(false);
    expect(item.answer).toBeUndefined();
  });

  it("keeps a marked MCQ answer", () => {
    const sections = readPrimaryScanSections(
      {
        sections: [
          {
            groupKind: "mcq",
            items: [
              {
                prompt: "১+১ = ?",
                options: ["১", "২", "৩", "৪"],
                correctIndex: 1,
              },
            ],
          },
        ],
      },
      types,
    );
    expect(sections[0].items[0].correctIndex).toBe(1);
  });

  it("drops repeated items and merges repeated sections", () => {
    const sections = readPrimaryScanSections(
      {
        sections: [
          { groupKind: "word_meaning", items: [{ prompt: "বই", answer: "Book" }] },
          {
            groupKind: "word_meaning",
            items: [
              { prompt: "বই", answer: "Book" },
              { prompt: "কলম", answer: "Pen" },
            ],
          },
        ],
      },
      types,
    );
    expect(sections).toHaveLength(1);
    expect(sections[0].items.map((item) => item.prompt)).toEqual([
      "বই",
      "কলম",
    ]);
  });
});

describe("mergePrimaryScanSections", () => {
  it("joins two pages and drops an item seen before", () => {
    const merged = mergePrimaryScanSections(
      [{ groupKind: "word_meaning", items: [{ prompt: "বই", answer: "Book" }] }],
      [
        {
          groupKind: "word_meaning",
          items: [
            { prompt: "বই", answer: "Book" },
            { prompt: "কলম", answer: "Pen" },
          ],
        },
        { groupKind: "mcq", items: [{ prompt: "১+১ = ?" }] },
      ],
    );
    expect(merged.map((section) => section.groupKind)).toEqual([
      "word_meaning",
      "mcq",
    ]);
    expect(merged[0].items).toHaveLength(2);
  });
});

describe("derivePrimaryScanStatus", () => {
  it("keeps a run processing until every page settles", () => {
    expect(derivePrimaryScanStatus([])).toBe("PROCESSING");
    expect(derivePrimaryScanStatus([page({ status: "queued" })])).toBe(
      "PROCESSING",
    );
    expect(derivePrimaryScanStatus([page({ status: "reading" })])).toBe(
      "PROCESSING",
    );
  });

  it("succeeds when any page found items and fails when none did", () => {
    expect(
      derivePrimaryScanStatus([
        page({ status: "done", itemsFound: 4 }),
        page({ index: 1, status: "failed" }),
      ]),
    ).toBe("SUCCEEDED");
    expect(
      derivePrimaryScanStatus([
        page({ status: "done", itemsFound: 0 }),
        page({ index: 1, status: "done", itemsFound: 0 }),
      ]),
    ).toBe("FAILED");
  });
});

describe("readGroupItems", () => {
  it("still marks the first option by default", () => {
    const items = readGroupItems(
      { items: [{ prompt: "১+১ = ?", options: ["১", "২", "৩", "৪"] }] },
      multipleChoice,
      5,
    );
    expect(items[0].correctIndex).toBe(0);
  });

  it("leaves the answer absent with keepUnmarked", () => {
    const items = readGroupItems(
      { items: [{ prompt: "১+১ = ?", options: ["১", "২", "৩", "৪"] }] },
      multipleChoice,
      5,
      { keepUnmarked: true },
    );
    expect("correctIndex" in items[0]).toBe(false);
    expect(items[0].answer).toBeUndefined();
  });
});
