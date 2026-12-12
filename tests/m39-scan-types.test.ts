import { describe, expect, it } from "vitest";
import { buildExtractionPrompt, readDrafts } from "@/lib/ai/extract";
import type { SectionTypeOption } from "@/lib/group-kinds";
import { resolveDraftQuestionTypeKey } from "@/lib/section-types";

function type(overrides: Partial<SectionTypeOption>): SectionTypeOption {
  return {
    id: overrides.key ?? "id",
    key: "gap_fill",
    label: "Gap Fill",
    labelBn: "ফাঁক পূরণ",
    instruction: "Fill in the gaps.",
    instructionBn: "ফাঁক পূরণ করো।",
    shape: "gap_fill",
    perItemMarks: 1,
    defaultChoose: 1,
    order: 0,
    isActive: true,
    targets: [],
    classLevels: [9],
    ...overrides,
  };
}

const catalog = [
  type({
    key: "gap_fill_words",
    label: "Gap Fill with Word Box",
    labelBn: "শব্দ বাক্স দিয়ে ফাঁক পূরণ",
    instruction: "Fill in the gaps with the words from the box.",
    instructionBn: "বাক্সের শব্দ দিয়ে ফাঁক পূরণ করো।",
    shape: "gap_fill",
  }),
  type({
    key: "information_transfer",
    label: "Information Transfer",
    labelBn: "তথ্য স্থানান্তর",
    instruction: "Read the passage and complete the table.",
    instructionBn: "অনুচ্ছেদটি পড়ে সারণিটি পূরণ করো।",
    shape: "table_completion",
  }),
  type({
    key: "matching_columns",
    label: "Matching Columns",
    labelBn: "স্তম্ভ মিলকরণ",
    instruction: "Match the columns.",
    instructionBn: "স্তম্ভ মিলাও।",
    shape: "matching",
  }),
];

describe("extraction prompt type catalog", () => {
  it("lists every offered type with its instruction and layout", () => {
    const prompt = buildExtractionPrompt({
      className: "নবম শ্রেণি",
      subjectName: "ইংরেজি ২য় পত্র",
      types: catalog,
    });

    expect(prompt).toContain("The paper is for নবম শ্রেণি · ইংরেজি ২য় পত্র.");
    expect(prompt).toContain(
      "- gap_fill_words — Gap Fill with Word Box — printed instruction:",
    );
    expect(prompt).toContain(
      '"Fill in the gaps with the words from the box." / "বাক্সের শব্দ দিয়ে ফাঁক পূরণ করো।"',
    );
    expect(prompt).toContain("- information_transfer — Information Transfer");
    expect(prompt).toContain("layout: table_completion");
    expect(prompt).toContain("- matching_columns — Matching Columns");
    expect(prompt).toContain("layout: matching");
    expect(prompt).toContain('"questionTypeKey"');
    expect(prompt).toContain("tableCompletion");
  });

  it("describes the printed table grid with band rows and spans", () => {
    const prompt = buildExtractionPrompt({ types: catalog });

    expect(prompt).toContain('"topRows"');
    expect(prompt).toContain('"colSpan"');
    expect(prompt).toContain("Rows printed above the header row");
    expect(prompt).toContain("never invent a gap, a column or text");
    expect(prompt).toContain("never the paper's own gap number or letter");
  });

  it("teaches the model to recognise the printed layouts", () => {
    const prompt = buildExtractionPrompt({ types: catalog });

    expect(prompt).toContain("Word box");
    expect(prompt).toContain("Information transfer");
    expect(prompt).toContain("Jumbled story");
    expect(prompt).toContain("matching");
    expect(prompt).toContain("sentenceOrder");
    expect(prompt.toLowerCase()).toContain("jumbled");
  });

  it("tells the model to keep per-item directions and tag blanks", () => {
    const prompt = buildExtractionPrompt({ types: catalog });

    expect(prompt).toContain("(Make a complex sentence)");
    expect(prompt).toContain('keeps its printed blank and question mark');
  });

  it("leaves the prompt alone when the paper's subject is unknown", () => {
    expect(buildExtractionPrompt()).not.toContain("question types printed");
  });
});

describe("extraction prompt across pages", () => {
  it("positions a middle page and asks it to finish a cut-off question", () => {
    const prompt = buildExtractionPrompt(undefined, {
      pageNumber: 2,
      pageCount: 3,
      hasNextPage: true,
      previousQuestion: "Read the following passage and answer the questions.",
    });

    expect(prompt).toContain("This image is page 2 of 3 of one scanned question paper.");
    expect(prompt).toContain("The second image is the start of the next page");
    expect(prompt).toContain(
      "finish a question that is visibly cut off at the bottom of this page",
    );
    expect(prompt).toContain("Never extract a question that begins on the next page.");
    expect(prompt).toContain("do not return that fragment as a question");
    expect(prompt).toContain("prints only a reading passage and no numbered question");
    expect(prompt).toContain("seen_passage or unseen_passage");
    expect(prompt).toContain(
      'The previous page ended with this question, already read: "Read the following passage and answer the questions."',
    );
  });

  it("marks the last page as the end of the scan", () => {
    const prompt = buildExtractionPrompt(undefined, {
      pageNumber: 3,
      pageCount: 3,
      hasNextPage: false,
    });

    expect(prompt).toContain("This image is page 3 of 3 of one scanned question paper.");
    expect(prompt).toContain("Nothing follows this page in the scan.");
    expect(prompt).not.toContain("The second image is the start of the next page");
    expect(prompt).not.toContain("The previous page ended with");
  });

  it("keeps the first page free of previous-page rules", () => {
    const prompt = buildExtractionPrompt(undefined, {
      pageNumber: 1,
      pageCount: 2,
      hasNextPage: true,
    });

    expect(prompt).toContain("This image is page 1 of 2");
    expect(prompt).not.toContain("continues something from the previous page");
  });

  it("adds no page rules to a single-image scan", () => {
    expect(buildExtractionPrompt()).not.toContain("one scanned question paper");
  });
});

describe("extraction reply keeps the detected type", () => {
  it("normalises the key the model returns", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "Information Transfer",
            language: "EN",
            stem: "",
            passage: "A short passage.",
            tableCompletion: {
              caption: "Neil Armstrong",
              columns: ["Event", "Year"],
              rows: [[{ text: "", gap: true }, { text: "1969" }]],
            },
            gapAnswers: ["Was born"],
            parts: [],
            marks: 5,
          },
        ],
      }),
    );

    expect(drafts?.[0]?.questionTypeKey).toBe("information_transfer");
  });

  it("drops a null type so the commit fallback applies", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: null,
            language: "EN",
            stem: "Write a paragraph.",
            parts: [{ key: "a", text: "Write a paragraph.", marks: 10 }],
            marks: 10,
          },
        ],
      }),
    );

    expect(drafts?.[0]?.questionTypeKey).toBeUndefined();
  });
});

describe("topic items merge cleanup", () => {
  const topicCatalog = [
    type({
      key: "changing_sentences",
      label: "Transformation of Sentences",
      labelBn: "Transformation of Sentences",
      instruction: "Transformation of Sentences",
      instructionBn: "Transformation of Sentences",
      shape: "topic",
    }),
    type({
      key: "tag_questions",
      label: "Tag Questions",
      labelBn: "Tag Questions",
      instruction: "Tag Questions",
      instructionBn: "Tag Questions",
      shape: "topic",
    }),
    type({
      key: "essay",
      label: "Essay",
      labelBn: "প্রবন্ধ",
      instruction: "Write an essay:",
      instructionBn: "প্রবন্ধ লেখো:",
      shape: "topic",
    }),
    type({
      key: "srijonshil",
      label: "Creative questions",
      labelBn: "সৃজনশীল প্রশ্ন",
      instruction: "Creative questions",
      instructionBn: "সৃজনশীল প্রশ্ন",
      shape: "parts",
    }),
  ];

  it("splits lettered transformation items into one question each", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "changing_sentences",
            language: "EN",
            stem: "",
            marks: 2,
            parts: [
              {
                key: "a",
                text: "He goes to school every day. (Make it interrogative)",
                marks: 1,
              },
              {
                key: "b",
                text: "She is very attentive to her studies. (Make it exclamatory)",
                marks: 1,
              },
            ],
          },
        ],
      }),
      "EN",
      topicCatalog,
    );

    expect(drafts).toHaveLength(2);
    expect(drafts?.[0]?.stem).toContain("Make it interrogative");
    expect(drafts?.[0]?.parts).toEqual([]);
    expect(drafts?.[0]?.marks).toBe(1);
    expect(drafts?.[0]?.questionTypeKey).toBe("changing_sentences");
    expect(drafts?.[1]?.stem).toContain("Make it exclamatory");
  });

  it("splits lettered tag-question sentences the same way", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "tag_questions",
            language: "EN",
            stem: "",
            marks: 5,
            parts: [
              { key: "a", text: "He is a doctor", marks: 1 },
              { key: "b", text: "She went to Dhaka yesterday", marks: 1 },
              { key: "c", text: "They are playing football", marks: 1 },
            ],
          },
        ],
      }),
      "EN",
      topicCatalog,
    );

    expect(drafts).toHaveLength(3);
    expect(drafts?.map((draft) => draft.stem)).toEqual([
      "He is a doctor, ______?",
      "She went to Dhaka yesterday, ______?",
      "They are playing football, ______?",
    ]);
  });

  it("keeps a direction printed inside a transformation item", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "changing_sentences",
            language: "EN",
            stem: "",
            marks: 1,
            parts: [
              {
                key: "a",
                text: "Though he is poor, he is honest. (Make it a simple sentence)",
                marks: 1,
              },
              {
                key: "b",
                text: "He studied hard so that he could pass. (Make it a complex sentence)",
                marks: 1,
              },
            ],
          },
        ],
      }),
      "EN",
      topicCatalog,
    );

    expect(drafts?.map((draft) => draft.stem)).toEqual([
      "Though he is poor, he is honest. (Make it a simple sentence)",
      "He studied hard so that he could pass. (Make it a complex sentence)",
    ]);
  });

  it("keeps one written topic item whole", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "essay",
            language: "EN",
            stem: "",
            marks: 20,
            parts: [
              {
                key: "a",
                text: "Write an essay on the importance of reading books.",
                marks: 20,
              },
            ],
          },
        ],
      }),
      "EN",
      topicCatalog,
    );

    expect(drafts).toHaveLength(1);
    expect(drafts?.[0]?.parts).toHaveLength(1);
  });

  it("never splits a creative question's parts", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "srijonshil",
            language: "EN",
            stem: "Read the passage and answer the questions.",
            marks: 10,
            parts: [
              { key: "a", text: "What does the passage say?", marks: 2 },
              { key: "b", text: "Why did the writer say so?", marks: 4 },
              { key: "c", text: "What is the main idea?", marks: 4 },
            ],
          },
        ],
      }),
      "EN",
      topicCatalog,
    );

    expect(drafts).toHaveLength(1);
    expect(drafts?.[0]?.parts).toHaveLength(3);
  });
});

describe("tag question blank repair", () => {
  const tagCatalog = [
    type({
      key: "tag_questions",
      label: "Tag Questions",
      labelBn: "Tag Questions",
      instruction: "Tag Questions",
      instructionBn: "Tag Questions",
      shape: "topic",
    }),
  ];

  it("adds the dropped trailing blank and question mark", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "tag_questions",
            language: "EN",
            stem: "Congratulations, Karim! You have made an excellent result.",
            marks: 1,
          },
        ],
      }),
      "EN",
      tagCatalog,
    );

    expect(drafts?.[0]?.stem).toBe(
      "Congratulations, Karim! You have made an excellent result, ______?",
    );
  });

  it("leaves a printed blank alone", () => {
    const stem = "He is a doctor, ______?";
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "tag_questions",
            language: "EN",
            stem,
            marks: 1,
          },
        ],
      }),
      "EN",
      tagCatalog,
    );

    expect(drafts?.[0]?.stem).toBe(stem);
  });

  it("does not touch another topic type", () => {
    const stem = "Health is wealth.";
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "changing_sentences",
            language: "EN",
            stem,
            marks: 1,
          },
        ],
      }),
      "EN",
      tagCatalog,
    );

    expect(drafts?.[0]?.stem).toBe(stem);
  });
});

describe("lettered MCQ and short-question splitting", () => {
  const paperCatalog = [
    type({
      key: "bohunirbachoni",
      label: "Multiple choice",
      labelBn: "বহুনির্বাচনি প্রশ্ন",
      instruction: "Multiple choice",
      instructionBn: "বহুনির্বাচনি প্রশ্ন",
      shape: "mcq",
    }),
    type({
      key: "short_written",
      label: "Short written questions",
      labelBn: "ছোট লিখিত/সংক্ষিপ্ত প্রশ্ন",
      instruction: "Answer the following questions:",
      instructionBn: "নিচের প্রশ্নগুলোর উত্তর দাও:",
      shape: "pair",
      perItemMarks: 2,
    }),
  ];

  it("turns a merged MCQ block into one MCQ per lettered item", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "bohunirbachoni",
            language: "EN",
            stem: "Choose the correct answer from the following alternatives.",
            marks: 2,
            parts: [
              {
                key: "a",
                text: "Meherjan is a victim of —.",
                marks: 1,
                options: [
                  "(i) drought",
                  "(ii) famine",
                  "(iii) river erosion",
                  "(iv) cyclone",
                ],
                correctIndex: 2,
              },
              {
                key: "b",
                text: "The word 'demolish' means —.",
                marks: 1,
                options: [
                  "(i) build",
                  "(ii) preserve",
                  "(iii) destroy",
                  "(iv) support",
                ],
                correctIndex: 2,
              },
            ],
          },
        ],
      }),
      "EN",
      paperCatalog,
    );

    expect(drafts).toHaveLength(2);
    expect(drafts?.[0]).toMatchObject({
      type: "MCQ",
      stem: "Meherjan is a victim of —.",
      options: ["drought", "famine", "river erosion", "cyclone"],
      correctIndex: 2,
      parts: [],
      marks: 1,
      questionTypeKey: "bohunirbachoni",
    });
    expect(drafts?.[1]?.stem).toBe("The word 'demolish' means —.");
  });

  it("splits lettered short questions into one question each", () => {
    const drafts = readDrafts(
      JSON.stringify({
        questions: [
          {
            type: "CQ",
            questionTypeKey: "short_written",
            language: "EN",
            stem: "Answer the following questions.",
            marks: 10,
            parts: [
              {
                key: "a",
                text: "Why does the author call the Jamuna greedy?",
                marks: 2,
              },
              {
                key: "b",
                text: "How can we stop river erosion?",
                marks: 2,
              },
            ],
          },
        ],
      }),
      "EN",
      paperCatalog,
    );

    expect(drafts).toHaveLength(2);
    expect(drafts?.map((draft) => draft.stem)).toEqual([
      "Why does the author call the Jamuna greedy?",
      "How can we stop river erosion?",
    ]);
    expect(drafts?.[0]?.marks).toBe(2);
    expect(drafts?.[0]?.parts).toEqual([]);
  });

  it("tells the model not to merge MCQ items or print option markers", () => {
    const prompt = buildExtractionPrompt({ types: paperCatalog });

    expect(prompt).toContain("Never merge the items into one CQ");
    expect(prompt).toContain('"(i)", "(ii)", "(iii)", "(iv)"');
  });
});

describe("commit resolves the scanned type against the class catalog", () => {
  const fallback = type({ key: "gap_fill_passage", shape: "gap_fill" });

  it("keeps a typed key offered for the subject", () => {
    expect(
      resolveDraftQuestionTypeKey(
        { type: "CQ", questionTypeKey: "information_transfer" },
        catalog,
        fallback,
      ),
    ).toBe("information_transfer");
  });

  it("ignores a key the subject does not offer", () => {
    expect(
      resolveDraftQuestionTypeKey(
        { type: "CQ", questionTypeKey: "punctuation" },
        catalog,
        fallback,
      ),
    ).toBe("gap_fill_passage");
  });

  it("ignores a typed key whose shape stores a different question type", () => {
    const mcqType = type({ key: "bohunirbachoni", shape: "mcq" });
    expect(
      resolveDraftQuestionTypeKey(
        { type: "CQ", questionTypeKey: "bohunirbachoni" },
        [...catalog, mcqType],
        fallback,
      ),
    ).toBe("gap_fill_passage");
  });

  it("falls back to nothing when the subject offers no type of that shape", () => {
    expect(
      resolveDraftQuestionTypeKey(
        { type: "MCQ", questionTypeKey: null },
        catalog,
        null,
      ),
    ).toBeNull();
  });
});
