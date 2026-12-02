import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCurriculumPrompt } from "@/lib/ai/generate";
import {
  callProvider,
  WEB_SEARCH_FALLBACK_NOTICE,
  webCapability,
  type AiConfig,
} from "@/lib/ai/provider";
import {
  effectiveGenerationAmount,
  parseCurriculumGenerationRequest,
} from "@/lib/generation-request";
import { readBooksEnabled } from "@/lib/platform-settings";
import { parseChapterImport } from "@/lib/taxonomy-import";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseChapterImport", () => {
  it("reads an object shaped like {\"chapters\": [...]}", () => {
    const result = parseChapterImport(
      JSON.stringify({
        chapters: [
          {
            title: "  Chapter   1: Plants ",
            titleBn: "প্রথম অধ্যায়",
            lessons: ["Roots", { title: "Leaves", titleBn: "পাতা" }],
          },
          { title: "Chapter 2", lessons: null },
        ],
      }),
    );

    expect(result).toEqual({
      ok: true,
      chapters: [
        {
          title: "Chapter 1: Plants",
          titleBn: "প্রথম অধ্যায়",
          lessons: [
            { title: "Roots", titleBn: null },
            { title: "Leaves", titleBn: "পাতা" },
          ],
        },
        { title: "Chapter 2", titleBn: null, lessons: [] },
      ],
    });
  });

  it("reads a bare array of chapters", () => {
    const result = parseChapterImport(
      JSON.stringify([{ title: "Chapter 1" }, "Chapter 2"]),
    );
    // A bare string is not a chapter object, so the whole payload is refused.
    expect(result.ok).toBe(false);

    const onlyObjects = parseChapterImport(
      JSON.stringify([{ title: "Chapter 1" }, { title: "Chapter 2" }]),
    );
    expect(onlyObjects).toEqual({
      ok: true,
      chapters: [
        { title: "Chapter 1", titleBn: null, lessons: [] },
        { title: "Chapter 2", titleBn: null, lessons: [] },
      ],
    });
  });

  it("drops chapter titles that repeat inside the payload", () => {
    const result = parseChapterImport(
      JSON.stringify({
        chapters: [
          { title: "Chapter 1" },
          { title: " chapter   1 " },
          { title: "Chapter 2" },
        ],
      }),
    );
    expect(result.ok && result.chapters.map((chapter) => chapter.title)).toEqual(
      ["Chapter 1", "Chapter 2"],
    );
  });

  it("explains invalid JSON and bad shapes", () => {
    expect(parseChapterImport("{ nope").ok).toBe(false);
    expect(parseChapterImport("{ nope")).toMatchObject({
      ok: false,
      error: expect.stringContaining("not valid JSON"),
    });

    expect(parseChapterImport(JSON.stringify({ list: [] }))).toMatchObject({
      ok: false,
      error: expect.stringContaining('{"chapters": [...]}'),
    });

    expect(parseChapterImport(JSON.stringify([]))).toMatchObject({
      ok: false,
      error: "No chapters were found in this list.",
    });
  });

  it("refuses blank titles, over-long titles and over-cap lists", () => {
    expect(
      parseChapterImport(JSON.stringify({ chapters: [{ title: "   " }] })),
    ).toMatchObject({ ok: false, error: "Chapter 1 needs a title." });

    expect(
      parseChapterImport(
        JSON.stringify({ chapters: [{ title: "a".repeat(201) }] }),
      ),
    ).toMatchObject({ ok: false, error: expect.stringContaining("200 characters") });

    const many = Array.from({ length: 201 }, (_, index) => ({
      title: `Chapter ${index + 1}`,
    }));
    expect(parseChapterImport(JSON.stringify({ chapters: many }))).toMatchObject({
      ok: false,
      error: "Add at most 200 chapters at a time.",
    });

    const tooManyLessons = parseChapterImport(
      JSON.stringify({
        chapters: [
          {
            title: "Chapter 1",
            lessons: Array.from({ length: 101 }, (_, index) => `Lesson ${index}`),
          },
        ],
      }),
    );
    expect(tooManyLessons).toMatchObject({
      ok: false,
      error: "Chapter 1 has more than 100 lessons.",
    });
  });
});

describe("buildCurriculumPrompt", () => {
  const input = {
    className: "Nine",
    classNameBn: "নবম",
    subjectName: "Science",
    subjectNameBn: "বিজ্ঞান",
    chapters: [
      {
        id: "c1",
        title: "Chapter One",
        titleBn: "প্রথম অধ্যায়",
        lessons: ["Roots", "Leaves"],
      },
      { id: "c2", title: "Chapter Two", lessons: [] },
    ],
    type: "CQ" as const,
    amount: 4,
    language: "BN" as const,
    webSearch: false,
  };

  it("names the class, subject and every chapter", () => {
    const prompt = buildCurriculumPrompt(input);
    expect(prompt).toContain("Class Nine");
    expect(prompt).toContain("Science");
    expect(prompt).toContain("Chapter One");
    expect(prompt).toContain("Chapter Two");
    expect(prompt).toContain("lessons: Roots; Leaves");
    expect(prompt).toContain("Write exactly 4 questions of the type creative (CQ)");
    expect(prompt).toContain("Write every question in Bangla");
  });

  it("does not carry the book-only source rules", () => {
    const prompt = buildCurriculumPrompt(input);
    expect(prompt.toLowerCase()).not.toContain("complete source");
    expect(prompt.toLowerCase()).not.toContain("never use outside knowledge");
  });

  it("mentions web search only when it is on", () => {
    expect(buildCurriculumPrompt(input)).not.toContain("Use the web search tool");
    expect(buildCurriculumPrompt({ ...input, webSearch: true })).toContain(
      "Use the web search tool",
    );
  });

  it("asks for exactly the number of objects in the array", () => {
    expect(buildCurriculumPrompt(input)).toContain(
      'The "questions" array must hold exactly 4 question objects',
    );
  });

  it("states the difficulty the run was asked for", () => {
    expect(buildCurriculumPrompt(input)).toContain(
      "mix the levels across the set",
    );
    expect(
      buildCurriculumPrompt({ ...input, difficulty: "HARD" }),
    ).toContain('Set "difficulty" to "HARD" on every question');
    expect(
      buildCurriculumPrompt({ ...input, difficulty: "EASY" }),
    ).not.toContain("mix the levels across the set");
  });

  it("lists the questions already written when topping up", () => {
    const prompt = buildCurriculumPrompt({ ...input, amount: 2 }, [
      "A passage about roots",
      "A question about leaves",
    ]);
    expect(prompt).toContain("write 2 more that test different facts");
    expect(prompt).toContain("1. A passage about roots");
    expect(prompt).toContain("2. A question about leaves");
  });

  it("asks each question to name the chapter it came from", () => {
    const prompt = buildCurriculumPrompt(input);
    expect(prompt).toContain(
      'Set "chapter" to the number of the chapter from the list above that each question comes from.',
    );
    expect(prompt).toContain('{"chapter":1,"type":"CQ"');
    expect(
      buildCurriculumPrompt({ ...input, type: "MCQ" }),
    ).toContain('{"chapter":1,"type":"MCQ"');
  });
});

describe("effectiveGenerationAmount", () => {
  it("multiplies the typed count only in per-chapter mode", () => {
    expect(effectiveGenerationAmount(15, "total", 3)).toBe(15);
    expect(effectiveGenerationAmount(15, "perChapter", 3)).toBe(45);
    expect(effectiveGenerationAmount(15, "perChapter", 0)).toBe(0);
    expect(effectiveGenerationAmount(30, "perChapter", 4)).toBe(120);
    expect(effectiveGenerationAmount(30, "perChapter", 53)).toBe(1590);
  });
});

describe("readBooksEnabled", () => {
  it("is off unless the stored value is exactly true", () => {
    expect(readBooksEnabled(undefined)).toBe(false);
    expect(readBooksEnabled(null)).toBe(false);
    expect(readBooksEnabled({})).toBe(false);
    expect(readBooksEnabled([])).toBe(false);
    expect(readBooksEnabled("true")).toBe(false);
    expect(readBooksEnabled({ booksEnabled: "true" })).toBe(false);
    expect(readBooksEnabled({ booksEnabled: false })).toBe(false);
    expect(readBooksEnabled({ booksEnabled: true })).toBe(true);
  });
});

describe("webCapability", () => {
  const config = (provider: string): AiConfig => ({
    provider,
    model: "test-model",
    apiKey: "test-key",
  });

  it("supports the providers that search on the server", () => {
    expect(webCapability(config("anthropic"))).toEqual({ supported: true });
    expect(webCapability(config("openrouter"))).toEqual({ supported: true });
  });

  it("explains why the others cannot search", () => {
    for (const provider of ["openai", "deepseek", "other"]) {
      const result = webCapability(config(provider));
      expect(result.supported).toBe(false);
      expect(result.reason).toBeTruthy();
    }
  });
});

const SSE_SUCCESS = [
  "event: content_block_delta",
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"{\\"questions\\":[]}"}}',
  "",
  "event: message_delta",
  'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":12}}',
  "",
].join("\n");

function anthropicSuccess() {
  return new Response(SSE_SUCCESS, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function chatSuccess() {
  return Response.json({
    choices: [
      { message: { content: '{"questions":[]}' }, finish_reason: "stop" },
    ],
    usage: { total_tokens: 42 },
  });
}

function stubFetch(responses: (() => Response)[]) {
  const bodies: Record<string, unknown>[] = [];
  const stub = vi.fn(async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const next = responses[bodies.length - 1] ?? responses[responses.length - 1];
    return next();
  });
  vi.stubGlobal("fetch", stub);
  return bodies;
}

const anthropic: AiConfig = {
  provider: "anthropic",
  model: "claude-sonnet-5-5",
  apiKey: "test-key",
};

const openrouter: AiConfig = {
  provider: "openrouter",
  model: "google/gemini-3-pro",
  apiKey: "test-key",
};

describe("provider web search", () => {
  it("sends Anthropic the current search tool and reports it was used", async () => {
    const bodies = stubFetch([anthropicSuccess]);
    const result = await callProvider(anthropic, {
      prompt: "Write questions.",
      webSearch: true,
    });

    expect(result).toMatchObject({ ok: true, webSearchUsed: true });
    expect(bodies[0].tools).toEqual([
      { type: "web_search_20260209", name: "web_search", max_uses: 4 },
    ]);
  });

  it("sends no tools when web search is off", async () => {
    const bodies = stubFetch([anthropicSuccess]);
    const result = await callProvider(anthropic, { prompt: "Write questions." });

    expect(result).toMatchObject({ ok: true, webSearchUsed: false });
    expect(bodies[0]).not.toHaveProperty("tools");
  });

  it("falls back to the older search tool, then to a plain call", async () => {
    const rejected = () => new Response("bad request", { status: 400 });
    const bodies = stubFetch([rejected, rejected, anthropicSuccess]);

    const result = await callProvider(anthropic, {
      prompt: "Write questions.",
      webSearch: true,
    });

    expect(bodies.map((body) => body.tools)).toEqual([
      [{ type: "web_search_20260209", name: "web_search", max_uses: 4 }],
      [{ type: "web_search_20250305", name: "web_search", max_uses: 4 }],
      undefined,
    ]);
    expect(result).toMatchObject({
      ok: true,
      webSearchUsed: false,
      notice: WEB_SEARCH_FALLBACK_NOTICE,
    });
  });

  it("adds OpenRouter's web plugin next to no other plugin", async () => {
    const bodies = stubFetch([chatSuccess]);
    const result = await callProvider(openrouter, {
      prompt: "Write questions.",
      webSearch: true,
    });

    expect(result).toMatchObject({ ok: true, webSearchUsed: true });
    expect(bodies[0].plugins).toEqual([{ id: "web", max_results: 5 }]);
  });

  it("drops the plugin and JSON mode on a 400 and says so", async () => {
    const bodies = stubFetch([
      () => new Response("bad request", { status: 400 }),
      chatSuccess,
    ]);
    const result = await callProvider(openrouter, {
      prompt: "Write questions.",
      webSearch: true,
    });

    expect(bodies[0]).toHaveProperty("response_format");
    expect(bodies[0].plugins).toEqual([{ id: "web", max_results: 5 }]);
    expect(bodies[1]).not.toHaveProperty("plugins");
    expect(bodies[1]).not.toHaveProperty("response_format");
    expect(result).toMatchObject({
      ok: true,
      webSearchUsed: false,
      notice: WEB_SEARCH_FALLBACK_NOTICE,
    });
  });
});

describe("parseCurriculumGenerationRequest", () => {
  const base = {
    chapterIds: ["c1"],
    availableChapterIds: ["c1", "c2"],
    type: "cq",
    amount: "5",
    language: "bn",
    webSearch: "on",
  };

  it("accepts and normalizes the picker's values", () => {
    expect(
      parseCurriculumGenerationRequest({
        ...base,
        chapterIds: [" c1 ", "c1", "c2", 7],
      }),
    ).toEqual({
      ok: true,
      data: {
        chapterIds: ["c1", "c2"],
        lessonIds: [],
        types: [{ key: "", amount: 5 }],
        fallbackType: "CQ",
        amountMode: "total",
        language: "BN",
        webSearch: true,
        difficulty: "AUTO",
      },
    });

    expect(
      parseCurriculumGenerationRequest({ ...base, webSearch: undefined }),
    ).toMatchObject({ ok: true, data: { webSearch: false } });
  });

  it("rejects an empty pick, a foreign chapter and bad options", () => {
    expect(
      parseCurriculumGenerationRequest({ ...base, chapterIds: [] }),
    ).toMatchObject({ ok: false, error: "Choose at least one chapter to generate from." });

    expect(
      parseCurriculumGenerationRequest({ ...base, chapterIds: ["c9"] }),
    ).toMatchObject({
      ok: false,
      error: "One of the chosen chapters is not in this subject.",
    });

    expect(
      parseCurriculumGenerationRequest({ ...base, type: "short" }),
    ).toMatchObject({ ok: false, error: "Choose at least one question type." });

    for (const amount of [0, 31, 2.5, "many"]) {
      expect(
        parseCurriculumGenerationRequest({ ...base, amount }),
      ).toMatchObject({ ok: false });
    }

    expect(
      parseCurriculumGenerationRequest({ ...base, language: "FR" }),
    ).toMatchObject({ ok: false, error: "Choose Bangla, English or a mix." });
  });

  it("keeps only the chosen lessons of the chosen chapters", () => {
    const lessons = [
      { lessonId: "l1", chapterId: "c1" },
      { lessonId: "l2", chapterId: "c1" },
      { lessonId: "l3", chapterId: "c2" },
    ];

    expect(
      parseCurriculumGenerationRequest({
        ...base,
        lessonIds: [" l1 ", "l1", "l2"],
        availableLessons: lessons,
      }),
    ).toMatchObject({
      ok: true,
      data: { chapterIds: ["c1"], lessonIds: ["l1", "l2"] },
    });

    expect(
      parseCurriculumGenerationRequest({
        ...base,
        lessonIds: ["l3"],
        availableLessons: lessons,
      }),
    ).toMatchObject({
      ok: false,
      error: "That lesson does not belong to the chosen chapter.",
    });

    expect(
      parseCurriculumGenerationRequest({
        ...base,
        lessonIds: ["unknown"],
        availableLessons: lessons,
      }),
    ).toMatchObject({ ok: false });
  });

  it("reads the per-chapter switch and defaults to a total", () => {
    for (const value of ["perChapter", "per-chapter", " CHAPTER "]) {
      expect(
        parseCurriculumGenerationRequest({ ...base, amountMode: value }),
      ).toMatchObject({ ok: true, data: { amountMode: "perChapter" } });
    }

    for (const value of [undefined, "", "everything", 3]) {
      expect(
        parseCurriculumGenerationRequest({ ...base, amountMode: value }),
      ).toMatchObject({ ok: true, data: { amountMode: "total" } });
    }
  });

  it("accepts the three fixed levels and falls back to Auto", () => {
    for (const level of ["easy", "MEDIUM", " Hard "]) {
      expect(
        parseCurriculumGenerationRequest({ ...base, difficulty: level }),
      ).toMatchObject({ ok: true, data: { difficulty: level.trim().toUpperCase() } });
    }

    for (const value of [undefined, "", "impossible", 3]) {
      expect(
        parseCurriculumGenerationRequest({ ...base, difficulty: value }),
      ).toMatchObject({ ok: true, data: { difficulty: "AUTO" } });
    }
  });
});
