import { describe, expect, it } from "vitest";
import {
  buildQuestionTypeFilterOptions,
  parseQuestionTypeFilter,
  questionTypeFilterValue,
  splitQuestionTypeFacets,
} from "@/lib/question-type-filter";

const types = [
  { key: "bohunirbachoni", label: "Multiple choice", labelBn: "বহুনির্বাচনি" },
  { key: "srijonshil", label: "Creative questions", labelBn: "সৃজনশীল প্রশ্ন" },
  {
    key: "gap_fill_passage",
    label: "Fill in the gaps (passage)",
    labelBn: "অনুচ্ছেদের শূন্যস্থান পূরণ",
  },
];

describe("question type filter value", () => {
  it("round-trips a registry key", () => {
    const parsed = parseQuestionTypeFilter("key:gap_fill_passage");
    expect(parsed).toEqual({ questionTypeKey: "gap_fill_passage", sourceType: "" });
    expect(questionTypeFilterValue(parsed)).toBe("key:gap_fill_passage");
  });

  it("round-trips an imported type name", () => {
    const parsed = parseQuestionTypeFilter("src:বহুনির্বাচনি প্রশ্ন");
    expect(parsed).toEqual({ questionTypeKey: "", sourceType: "বহুনির্বাচনি প্রশ্ন" });
    expect(questionTypeFilterValue(parsed)).toBe("src:বহুনির্বাচনি প্রশ্ন");
  });

  it("treats anything else as no filter", () => {
    expect(parseQuestionTypeFilter("")).toEqual({
      questionTypeKey: "",
      sourceType: "",
    });
    expect(parseQuestionTypeFilter("CQ")).toEqual({
      questionTypeKey: "",
      sourceType: "",
    });
    expect(questionTypeFilterValue({ questionTypeKey: " ", sourceType: null })).toBe("");
  });

  it("prefers the registry key when both fields are set", () => {
    expect(
      questionTypeFilterValue({ questionTypeKey: "srijonshil", sourceType: "CQ" }),
    ).toBe("key:srijonshil");
  });
});

describe("question type facets", () => {
  it("merges imported names whose questions all carry a registry key", () => {
    const facets = splitQuestionTypeFacets([
      { questionTypeKey: "completing_story", sourceType: "Completing Stories" },
      { questionTypeKey: "completing_story", sourceType: "Completing a Story" },
    ]);
    expect(facets).toEqual({ keys: ["completing_story"], sourceTypes: [] });

    const options = buildQuestionTypeFilterOptions({
      ...facets,
      types: [
        { key: "completing_story", label: "Completing a story", labelBn: "গল্প" },
      ],
      bengali: false,
    });
    expect(options).toEqual([
      { value: "key:completing_story", label: "Completing a story" },
    ]);
  });

  it("keeps an imported name while any question under it is unkeyed", () => {
    const facets = splitQuestionTypeFacets([
      { questionTypeKey: "essay", sourceType: "Composition" },
      { questionTypeKey: null, sourceType: "Composition" },
      { questionTypeKey: "essay", sourceType: "প্রবন্ধ রচনা" },
    ]);
    expect(facets.keys).toEqual(["essay"]);
    expect(facets.sourceTypes).toEqual(["Composition"]);
  });
});

describe("question type filter options", () => {
  it("orders registry types by the registry and localises the label", () => {
    const options = buildQuestionTypeFilterOptions({
      keys: ["gap_fill_passage", "bohunirbachoni"],
      sourceTypes: [],
      types,
      bengali: true,
    });
    expect(options).toEqual([
      { value: "key:bohunirbachoni", label: "বহুনির্বাচনি" },
      { value: "key:gap_fill_passage", label: "অনুচ্ছেদের শূন্যস্থান পূরণ" },
    ]);
  });

  it("keeps an unknown key under its raw name after the registry types", () => {
    const options = buildQuestionTypeFilterOptions({
      keys: ["unknown_type", "srijonshil"],
      sourceTypes: [],
      types,
      bengali: false,
    });
    expect(options.map((option) => option.value)).toEqual([
      "key:srijonshil",
      "key:unknown_type",
    ]);
    expect(options[1].label).toBe("unknown_type");
  });

  it("appends imported names the registry does not already name", () => {
    const options = buildQuestionTypeFilterOptions({
      keys: ["srijonshil"],
      sourceTypes: ["সৃজনশীল প্রশ্ন", "সিদ্ধান্ত গ্রহণ"],
      types,
      bengali: true,
    });
    expect(options.map((option) => option.value)).toEqual([
      "key:srijonshil",
      "src:সিদ্ধান্ত গ্রহণ",
    ]);
  });
});
