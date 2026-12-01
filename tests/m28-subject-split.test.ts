import { describe, expect, it } from "vitest";
import {
  buildChapterPaperMap,
  normalizeChapterTitle,
  paperForChapter,
} from "@/lib/subject-split";

const map = buildChapterPaperMap({
  "bangla|গদ্য ১ - সততার পুরস্কার": "bangla_1st",
  "bangla|অনুচ্ছেদ রচনা": "bangla_2nd",
  "english|Unit 1": "english_1st",
  "english|Right Forms of Verbs": "english_2nd",
});

describe("subject split", () => {
  it("collapses whitespace so titles from either source line up", () => {
    expect(normalizeChapterTitle("  গদ্য  ১ -  সততার পুরস্কার ")).toBe(
      "গদ্য ১ - সততার পুরস্কার",
    );
  });

  it("reads the paper stored for the subject and title", () => {
    expect(paperForChapter("bangla", "গদ্য ১ - সততার পুরস্কার", map)).toBe(
      "bangla_1st",
    );
    expect(paperForChapter("bangla", "অনুচ্ছেদ রচনা", map)).toBe("bangla_2nd");
    expect(paperForChapter("english", "Right Forms of Verbs", map)).toBe(
      "english_2nd",
    );
  });

  it("keeps same-named chapters of different subjects apart", () => {
    expect(paperForChapter("english", "Unit 1", map)).toBe("english_1st");
    expect(paperForChapter("bangla", "Unit 1", map)).toBe("bangla_1st");
  });

  it("falls back to the 1st paper for titles the map does not know", () => {
    expect(paperForChapter("bangla", "কাবুলিওয়ালা", map)).toBe("bangla_1st");
    expect(paperForChapter("english", "Prose", map)).toBe("english_1st");
  });

  it("normalizes the map keys when loading the JSON file", () => {
    const loaded = buildChapterPaperMap({ "bangla|গদ্য   ১ - সততার পুরস্কার": "bangla_1st" });
    expect(paperForChapter("bangla", "গদ্য ১ - সততার পুরস্কার", loaded)).toBe(
      "bangla_1st",
    );
  });
});
