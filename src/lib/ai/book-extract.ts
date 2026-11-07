import {
    callProvider,
    describeTransportError,
    readJson,
    type AiConfig,
    type ProviderAttachment,
} from "@/lib/ai/provider";
import {
    MAX_BLOCK_CHARS,
    plainTextOf,
    sanitizeBookHtml,
    splitBookHtml,
} from "@/lib/books";

export type BookLanguage = "BN" | "EN" | "MIXED";

export type OutlineChapter = {
    order: number;
    label: string;
    title: string;
    tocPage: number | null;
    confidence: "high" | "low";
};

export type BookOutline = {
    language: BookLanguage;
    coverPages: number[];
    frontMatterPages: number[];
    tocPages: number[];
    junkPages: number[];
    contentStartPage: number;
    printedOffset: number | null;
    chapters: OutlineChapter[];
};

export type BlockKind = "HEADING" | "SUBHEADING" | "NORMAL" | "LIST_ITEM";

export type ContentBlock = {
    chapter: number;
    kind: BlockKind;
    html: string;
    plainText: string;
};

export type ChunkPage = {
    page: number;
    skip: boolean;
    skipReason: string;
    blocks: ContentBlock[];
};

export type ChapterStart = { chapter: number; page: number; title: string };

export type ChunkContent = {
    pages: ChunkPage[];
    chapterStarts: ChapterStart[];
    continuesFromPrevious: boolean;
};

export type ExtractResult<T> =
    | { ok: true; value: T; tokensUsed: number | null }
    | { ok: false; error: string };

/* ------------------------------------------------------------------ */
/* Outline                                                             */
/* ------------------------------------------------------------------ */

const OUTLINE_PROMPT = (pages: number) => `You are reading the first ${pages} pages of a textbook used in a Bangladeshi school. The PDF may have no text layer, so read the page images themselves; never guess from memory.

Return one JSON object and nothing else:
{"language":"BN"|"EN"|"MIXED","coverPages":[],"frontMatterPages":[],"tocPages":[],"junkPages":[],"contentStartPage":1,"printedOffset":null,"chapters":[{"order":1,"label":"Chapter 1","title":"...","tocPage":9,"confidence":"high"}]}

Every page number is a PDF page number in this file, starting at 1.

Rules:
- coverPages: the front cover and any full-page picture or advertisement at the very start.
- frontMatterPages: title page, copyright page, publication details, preface, acknowledgement, instructions to teachers, a word list, and blank pages — anything before chapter 1 that is not the table of contents.
- tocPages: the pages that list the chapters (সূচিপত্র / Contents). They usually hold chapter names beside printed page numbers.
- junkPages: pages in this preview that carry no book text — stray advertisements, scanning artefacts, an entirely blank side.
- contentStartPage: the PDF page where the first chapter's own text begins, that is the first real content page after the table of contents. If there is no table of contents, use the first page after the cover.
- printedOffset: the page number printed on that first content page minus its PDF page number (printed 4 on PDF page 12 gives -8). Use null when no page number is printed.
- chapters: every chapter in the table of contents, in the order printed. "label" is the printed label — "Chapter One", "অধ্যায় ১", "Unit 3", "Lesson 1" — exactly as printed. "title" is the rest of that line, copied exactly. "tocPage" is the printed page number shown beside it, or null when none is printed. "confidence" is "high" when the row was clearly readable, otherwise "low".
- Copy titles exactly: Bangla stays Bangla and English stays English. Never translate, expand or renumber.
- If the contents list carries on beyond the pages you were given, return what you can see.
- If the book has no table of contents, use the chapter headings visible on these pages as chapters, with "confidence":"low" and "tocPage":null.
- Never list the table of contents, the cover or the preface as a chapter.`;

export async function extractOutline(
    config: AiConfig,
    attachment: ProviderAttachment,
    previewedPages: number,
): Promise<ExtractResult<BookOutline>> {
    let call;
    try {
        call = await callProvider(config, {
            prompt: OUTLINE_PROMPT(previewedPages),
            attachment,
            pdfEngine: "native",
        });
    } catch (error) {
        return { ok: false, error: describeTransportError(error) };
    }
    if (!call.ok) return call;

    const raw = readJson(call.text);
    if (!raw || typeof raw !== "object") {
        return {
            ok: false,
            error: "The AI outline was not valid JSON. Try the extraction again.",
        };
    }

    return {
        ok: true,
        value: coerceOutline(raw, previewedPages),
        tokensUsed: call.tokensUsed,
    };
}

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

const CONTENT_PROMPT = (options: {
    first: number;
    last: number;
    chapters: { order: number; label: string; title: string }[];
    contextPage: number | null;
    floorChapter: number;
}) => {
    const chapterList = options.chapters.length
        ? options.chapters
              .map(
                  (chapter) =>
                      `${chapter.order}. ${chapter.label}${chapter.title ? ` — ${chapter.title}` : ""}`,
              )
              .join("\n")
        : "No chapter list was found; use 0 for every block.";

    const contextNote =
        options.contextPage !== null
            ? `\n- Page ${options.contextPage} is repeated from the previous batch only as context. Do not return it in "pages".`
            : "";

    const wanted = [];
    for (let page = options.first; page <= options.last; page += 1) {
        if (page !== options.contextPage) wanted.push(page);
    }

    const floor = Math.max(1, options.floorChapter);
    const floorTitle = options.chapters[floor - 1];

    return `You are transcribing pages ${options.first}-${options.last} of a textbook used in a Bangladeshi school. The PDF may have no text layer, so read the page images themselves; never guess from memory.

This file holds exactly ${options.last - options.first + 1} pages: page 1 of the file is book page ${options.first} and the last is book page ${options.last}.

Chapters, numbered as used in the "chapter" field:
${chapterList}

Return one JSON object and nothing else:
{"continuesFromPrevious":false,"chapterStarts":[{"chapter":2,"page":27,"title":"..."}],"pages":[{"page":24,"skip":false,"skipReason":"","blocks":[{"chapter":1,"kind":"HEADING","html":"..."}]}]}

Return exactly one entry in "pages" for each of these book pages, in order: ${wanted.join(", ")}. Every one of them must appear, even a page with almost no text; a page you leave out is lost.
The batch begins inside chapter ${floor}${floorTitle ? ` (${floorTitle.label} — ${floorTitle.title})` : ""}. Its heading is not repeated here, so text that carries on from it belongs to chapter ${floor}, and a later chapter may only begin where its own heading is printed on the page.

Rules for the text:
- Copy every word exactly. Never translate, correct, summarise, modernise or complete a sentence. Bangla stays Bangla and English stays English.
- One block per paragraph, heading or list item, in reading order.
- "kind" is one of:
  - HEADING — a chapter title, or the largest and boldest heading on the page.
  - SUBHEADING — a smaller bold heading or a section label inside a chapter ("উদাহরণ", "Example 2", "৪.১ সংখ্যার ধারণা").
  - LIST_ITEM — one numbered or bulleted item; keep its number or bullet in the html.
  - NORMAL — body text, worked examples, tables written as text, and anything else.
- Keep inline emphasis, which is most of what a scanned page shows: <strong> for bold, <em> for italic, <u> for underline, <sup> and <sub> for superscripts and subscripts. A word printed in bold keeps <strong>. Use no other tags, and never <h1> to <h6>.
- Drop running heads, the chapter banner repeated on every page, page numbers, margin numbers and watermarks. Do not describe pictures; keep a reference printed in the text ("চিত্র ৩.১", "Figure 4").
- Write a table as one NORMAL block per row, with " | " between cells, in reading order.
- If a page is blank, an advertisement, or only a picture with no readable text, return it with "skip":true and a short skipReason.
- "chapter" is the number of the chapter the block is printed in, taken from the list above. It never goes backwards: once a page is in chapter 5, a later page in this batch is chapter 5 or a later chapter. A block you cannot place belongs to chapter ${floor}.
- "continuesFromPrevious" is true when the first line of page ${options.first} finishes a sentence or list that began on the page before it.
- "chapterStarts" lists each chapter whose heading appears in these pages, with the page where it appears.${contextNote}`;
};

export async function extractContentChunk(
    config: AiConfig,
    attachment: ProviderAttachment,
    options: {
        first: number;
        last: number;
        chapters: { order: number; label: string; title: string }[];
        /** The repeated page when this batch overlaps the previous one. */
        contextPage: number | null;
        /** The chapter running when this batch starts. */
        floorChapter: number;
    },
): Promise<ExtractResult<ChunkContent>> {
    let call;
    try {
        call = await callProvider(config, {
            prompt: CONTENT_PROMPT(options),
            attachment,
            pdfEngine: "native",
        });
    } catch (error) {
        return { ok: false, error: describeTransportError(error) };
    }
    if (!call.ok) return call;

    const raw = readJson(call.text);
    if (!raw || typeof raw !== "object") {
        return {
            ok: false,
            error: "The AI reply for these pages was not valid JSON.",
        };
    }

    return {
        ok: true,
        value: coerceChunk(raw, {
            first: options.first,
            last: options.last,
            maxChapter: options.chapters.length,
            floor: options.floorChapter,
        }),
        tokensUsed: call.tokensUsed,
    };
}

/* ------------------------------------------------------------------ */
/* Validators                                                          */
/* ------------------------------------------------------------------ */

function asText(value: unknown) {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
}

function asInt(value: unknown, min: number, max: number): number | null {
    const parsed =
        typeof value === "number"
            ? value
            : typeof value === "string"
              ? Number.parseInt(value.trim(), 10)
              : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
    return parsed;
}

function titleOf(value: unknown, max = 200) {
    return plainTextOf(asText(value)).slice(0, max);
}

function pageList(value: unknown, pages: number) {
    if (!Array.isArray(value)) return [];
    const seen = new Set<number>();
    for (const entry of value) {
        const page = asInt(entry, 1, pages);
        if (page !== null) seen.add(page);
    }
    return [...seen].sort((a, b) => a - b);
}

export function coerceOutline(raw: unknown, previewedPages: number): BookOutline {
    const record = (raw ?? {}) as Record<string, unknown>;
    const language = asText(record.language).toUpperCase();
    const offset = asInt(record.printedOffset, -500, 500);

    const chapters: OutlineChapter[] = [];
    for (const entry of Array.isArray(record.chapters) ? record.chapters : []) {
        if (!entry || typeof entry !== "object") continue;
        const chapter = entry as Record<string, unknown>;
        const title = titleOf(chapter.title);
        const label = titleOf(chapter.label, 80);
        if (!title && !label) continue;
        chapters.push({
            order: chapters.length + 1,
            label: label || `Chapter ${chapters.length + 1}`,
            title: title || label,
            tocPage: asInt(chapter.tocPage, 1, 10_000),
            confidence:
                asText(chapter.confidence).toLowerCase() === "low" ? "low" : "high",
        });
        if (chapters.length >= 200) break;
    }

    return {
        language:
            language === "EN" || language === "MIXED" ? language : "BN",
        coverPages: pageList(record.coverPages, previewedPages),
        frontMatterPages: pageList(record.frontMatterPages, previewedPages),
        tocPages: pageList(record.tocPages, previewedPages),
        junkPages: pageList(record.junkPages, previewedPages),
        contentStartPage: asInt(record.contentStartPage, 1, previewedPages) ?? 1,
        printedOffset: offset,
        chapters,
    };
}

const BLOCK_KINDS = new Set<BlockKind>([
    "HEADING",
    "SUBHEADING",
    "NORMAL",
    "LIST_ITEM",
]);

const MAX_BLOCKS_PER_PAGE = 60;

function normalizeKind(value: unknown): BlockKind {
    const key = asText(value).toUpperCase().replace(/[\s-]+/g, "_");
    return BLOCK_KINDS.has(key as BlockKind) ? (key as BlockKind) : "NORMAL";
}

export function blocksOf(
    value: unknown,
    maxChapter: number,
    cursor: { chapter: number },
): ContentBlock[] {
    if (!Array.isArray(value)) return [];
    const blocks: ContentBlock[] = [];

    for (const entry of value) {
        if (!entry || typeof entry !== "object") continue;
        const block = entry as Record<string, unknown>;

        const html = sanitizeBookHtml(asText(block.html ?? block.text));
        if (!html) continue;

        const ceiling = Math.max(1, maxChapter);
        const reported = asInt(block.chapter, 0, ceiling) ?? 0;
        // Models renumber chapters per batch and occasionally jump back, so a
        // single bad value would scatter one chapter's pages across the book.
        const chapter = Math.min(Math.max(reported, cursor.chapter), ceiling);
        cursor.chapter = chapter;
        const kind = normalizeKind(block.kind);

        for (const piece of splitBookHtml(html, MAX_BLOCK_CHARS)) {
            const plainText = plainTextOf(piece);
            if (!plainText) continue;
            blocks.push({ chapter, kind, html: piece, plainText });
            if (blocks.length >= MAX_BLOCKS_PER_PAGE) return blocks;
        }
    }

    return blocks;
}

export function coerceChunk(
    raw: unknown,
    bounds: { first: number; last: number; maxChapter: number; floor?: number },
): ChunkContent {
    const record = (raw ?? {}) as Record<string, unknown>;
    const pages: ChunkPage[] = [];
    const seen = new Set<number>();
    const cursor = { chapter: Math.max(1, bounds.floor ?? 1) };

    const incoming: { page: Record<string, unknown>; number: number }[] = [];
    for (const entry of Array.isArray(record.pages) ? record.pages : []) {
        if (!entry || typeof entry !== "object") continue;
        const page = entry as Record<string, unknown>;
        const number = asInt(page.page, bounds.first, bounds.last);
        if (number === null || seen.has(number)) continue;
        seen.add(number);
        incoming.push({ page, number });
    }

    // The chapter cursor walks the book in page order, so the model's ordering
    // must not decide which page inherits which chapter.
    incoming.sort((a, b) => a.number - b.number);

    for (const { page, number } of incoming) {
        const skip = page.skip === true;
        pages.push({
            page: number,
            skip,
            skipReason: skip ? titleOf(page.skipReason, 200) : "",
            blocks: skip ? [] : blocksOf(page.blocks, bounds.maxChapter, cursor),
        });
    }

    const chapterStarts: ChapterStart[] = [];
    for (const entry of Array.isArray(record.chapterStarts)
        ? record.chapterStarts
        : []) {
        if (!entry || typeof entry !== "object") continue;
        const start = entry as Record<string, unknown>;
        const chapter = asInt(start.chapter, 1, Math.max(1, bounds.maxChapter));
        const page = asInt(start.page, bounds.first, bounds.last);
        if (chapter === null || page === null) continue;
        chapterStarts.push({ chapter, page, title: titleOf(start.title) });
    }

    return {
        pages,
        chapterStarts,
        continuesFromPrevious: record.continuesFromPrevious === true,
    };
}
