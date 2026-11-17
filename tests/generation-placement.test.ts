import { describe, expect, it } from "vitest";
import { readDrafts } from "@/lib/ai/extract";
import {
    lessonForChapter,
    resolveChapterRef,
} from "@/lib/generation-placement";

const chapters = [
    { id: "c1", title: "Introduction to Economics", titleBn: "অর্থনীতির পরিচয়" },
    { id: "c2", title: "Demand and Supply", titleBn: "চাহিদা ও যোগান" },
    { id: "c3", title: "Money and Banking", titleBn: null },
];

describe("resolveChapterRef", () => {
    it("reads the 1-based chapter number the prompt asked for", () => {
        expect(resolveChapterRef(chapters, "1")).toBe("c1");
        expect(resolveChapterRef(chapters, " 2 ")).toBe("c2");
        expect(resolveChapterRef(chapters, "3")).toBe("c3");
        expect(resolveChapterRef(chapters, "Chapter 2")).toBe("c2");
    });

    it("falls back to the chapter title, in either language", () => {
        expect(resolveChapterRef(chapters, "demand and supply")).toBe("c2");
        expect(resolveChapterRef(chapters, "অর্থনীতির পরিচয়")).toBe("c1");
    });

    it("leaves a question unplaced when the chapter cannot be read", () => {
        expect(resolveChapterRef(chapters, "0")).toBeNull();
        expect(resolveChapterRef(chapters, "4")).toBeNull();
        expect(resolveChapterRef(chapters, "Chapter Five")).toBeNull();
        expect(resolveChapterRef(chapters, "")).toBeNull();
        expect(resolveChapterRef(chapters, null)).toBeNull();
        expect(resolveChapterRef(chapters, undefined)).toBeNull();
    });
});

describe("lessonForChapter", () => {
    const chapter = {
        lessons: [{ id: "l1" }, { id: "l2" }, { id: "l3" }],
    };

    it("uses the lesson when the run picked exactly one of them", () => {
        expect(lessonForChapter(chapter, new Set(["l2"]))).toBe("l2");
    });

    it("cannot tell several lessons apart, so it picks none", () => {
        expect(lessonForChapter(chapter, new Set(["l1", "l3"]))).toBeNull();
    });

    it("leaves the lesson empty when the whole chapter was chosen", () => {
        expect(lessonForChapter(chapter, new Set())).toBeNull();
        expect(lessonForChapter({ lessons: [] }, new Set(["l1"]))).toBeNull();
    });
});

describe("readDrafts chapter tag", () => {
    it("keeps the chapter the model reported on the draft", () => {
        const drafts = readDrafts(
            JSON.stringify({
                questions: [
                    {
                        chapter: 2,
                        type: "MCQ",
                        stem: "Which one is a need?",
                        options: ["Food", "Car", "Gold", "Yacht"],
                        correctIndex: 0,
                    },
                ],
            }),
        );

        expect(drafts).toHaveLength(1);
        expect(drafts?.[0].chapterRef).toBe("2");
    });

    it("keeps a chapter title as written and leaves a missing tag empty", () => {
        const drafts = readDrafts(
            JSON.stringify({
                questions: [
                    { type: "CQ", stem: "Write about demand.", chapterTitle: "Demand" },
                    { type: "CQ", stem: "Write about supply." },
                ],
            }),
        );

        expect(drafts?.map((draft) => draft.chapterRef)).toEqual([
            "Demand",
            null,
        ]);
    });
});
