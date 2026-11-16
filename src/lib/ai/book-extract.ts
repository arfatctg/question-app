import {
    callProvider,
    describeTransportError,
    readJson,
    type AiConfig,
    type ProviderAttachment,
} from "@/lib/ai/provider";
import { plainTextOf, sanitizeBookHtml } from "@/lib/books";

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
    /** The book's own name, as printed on the cover or title page. */
    title: string;
    titleBn: string;
    coverPages: number[];
    frontMatterPages: number[];
    tocPages: number[];
    junkPages: number[];
    contentStartPage: number;
    printedOffset: number | null;
    chapters: OutlineChapter[];
};

/** `[left, top, right, bottom]` as fractions of the page, origin top-left. */
export type IllustrationBox = [number, number, number, number];

export type PageIllustration = { index: number; box: IllustrationBox };

export type PageBody = {
    skip: boolean;
    skipReason: string;
    html: string;
    plainText: string;
    illustrations: PageIllustration[];
};

export type PageContent = PageBody & { page: number };

export type ChapterStart = { chapter: number; page: number; title: string };

export type ChunkContent = {
    pages: PageContent[];
    chapterStarts: ChapterStart[];
};

export type ExtractResult<T> =
    | { ok: true; value: T; tokensUsed: number | null }
    | { ok: false; error: string };

/* ------------------------------------------------------------------ */
/* Outline                                                             */
/* ------------------------------------------------------------------ */

const OUTLINE_PROMPT = (pages: number) => `You are reading the first ${pages} pages of a textbook used in a Bangladeshi school. They are attached as ${pages} images in page order: the first image is PDF page 1, the second is PDF page 2, and so on. Read the images themselves; never guess from memory.

Return one JSON object and nothing else:
{"language":"BN"|"EN"|"MIXED","title":"...","titleBn":"...","coverPages":[],"frontMatterPages":[],"tocPages":[],"junkPages":[],"contentStartPage":1,"printedOffset":null,"chapters":[{"order":1,"label":"Chapter 1","title":"...","tocPage":9,"confidence":"high"}]}

Every page number is a PDF page number in this file, starting at 1 (the number of the image in the order it was attached).

Rules:
- title: the book's own name, copied exactly from the cover or the title page — "চারুপাঠ", "উচ্চতর গণিত", "English for Today". Never the subject name, the class name or a file name. Use "" when neither the cover nor a title page is among these images.
- titleBn: the book's name in Bangla script when the book is Bangla ("BN"); use "" for an English book.
- coverPages: the front cover and any full-page picture or advertisement at the very start.
- frontMatterPages: title page, copyright page, publication details, preface, acknowledgement, instructions to teachers, a word list, and blank pages — anything before chapter 1 that is not the table of contents.
- tocPages: the pages that list the chapters (সূচিপত্র / সূচীপত্র / Contents). They usually hold chapter names beside printed page numbers.
- junkPages: pages in this preview that carry no book text — stray advertisements, scanning artefacts, an entirely blank side.
- contentStartPage: the PDF page where the first chapter's own text begins. Walk past the cover, the imprint/copyright page, blank sides, advertisements and the table of contents: the content starts on the first page that shows chapter 1's heading and its body text, not on the title page and not on সূচীপত্র. It is always greater than every page in tocPages. If there is no table of contents, use the first page after the cover and any front matter.
- printedOffset: the page number printed on that first content page minus its PDF page number (printed 4 on PDF page 12 gives -8). Use null when no page number is printed.
- chapters: every chapter in the table of contents, in the order printed. Read the names from সূচিপত্র rather than from memory. "label" is the printed label — "Chapter One", "অধ্যায় ১", "Unit 3", "Lesson 1" — exactly as printed. "title" is the rest of that line, copied exactly. "tocPage" is the printed page number shown beside it, or null when none is printed. "confidence" is "high" when the row was clearly readable, otherwise "low".
- Copy titles exactly: Bangla stays Bangla and English stays English. Never translate, expand or renumber.
- Never use a page number, a running head, the book title printed at the top of a page, or the word সূচিপত্র / সূচীপত্র / Contents as a chapter label or title.
- If the contents list carries on beyond the pages you were given, return what you can see.
- If the book has no table of contents, use the chapter headings visible on these pages as chapters, with "confidence":"low" and "tocPage":null.
- Never list the table of contents, the cover or the preface as a chapter.`;

export async function extractOutline(
    config: AiConfig,
    attachments: ProviderAttachment[],
    previewedPages: number,
): Promise<ExtractResult<BookOutline>> {
    let call;
    try {
        call = await callProvider(config, {
            prompt: OUTLINE_PROMPT(previewedPages),
            attachments,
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
/* Pages                                                               */
/* ------------------------------------------------------------------ */

export const LAYOUT_RULES = `Write ONE printed page, laid out the way it is printed:
- "html" is the whole page. Use:
  - <h2> only when a chapter title is printed on this page (usually the first page of a chapter);
  - <h3> for a section heading or sub-heading printed inside a chapter ("উদাহরণ", "Example 2", "৪.১ সংখ্যার ধারণা");
  - <p> for every paragraph, every line of a poem or song, every question stem and every worked example;
  - <ol> or <ul> with <li> for a numbered or bulleted list; keep the printed number or bullet;
  - <table> with <thead>, <tbody>, <tr>, <td> and <th> for a printed table, one cell per <td>;
  - <strong> for bold, <em> for italic, <u> for underline, <sup> and <sub> for superscripts and subscripts.
  Use no other tags, no <h1>, no <h4> to <h6>, and no style, class or other attributes.
- Drop the furniture that is not the page's own text: the book title printed at the top of every page (for example চারুপাঠ), the chapter banner repeated on each page, the page number printed at the top or bottom in Bangla or Latin digits, the publication year and publisher or board line (for example ২০২৬ or 2026), the class and subject strip, margin numbers, and watermarks. Keep only the body text the reader is meant to read.
- Illustrations: where the page shows a picture, drawing, photograph, diagram or chart, put the marker [[ILLUSTRATION:n]] on its own line exactly where the picture sits in reading order, and report that same n under "illustrations" with:
  - "box": [left, top, right, bottom] — decimal fractions of the page between 0 and 1, where 0 is the left or top edge and 1 is the right or bottom edge. The box must tightly bound the picture itself, not the whole page and not the text around it.
  n starts at 1 on each page. A page with no picture has "illustrations":[] and no marker.
- Never describe a picture in words. A caption printed under it is ordinary text: keep it as a <p>.
- Copy every word exactly. Never translate, correct, summarise, modernise or complete a sentence. Bangla stays Bangla and English stays English.
- A page that is blank, an advertisement, a colour plate, or a picture with no readable text gets "skip":true and a short skipReason. A page with text and a picture is not skipped.`;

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
        : "No chapter list was found.";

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

    return `You are transcribing pages ${options.first}-${options.last} of a textbook used in a Bangladeshi school. They are attached as ${options.last - options.first + 1} images in page order: the first image is book page ${options.first}, the last is book page ${options.last}. Read the images themselves; never guess from memory.

Chapters, numbered as used in "chapterStarts":
${chapterList}

Return one JSON object and nothing else:
{"chapterStarts":[{"chapter":2,"page":27,"title":"..."}],"pages":[{"page":24,"skip":false,"skipReason":"","html":"<p>…</p><p>[[ILLUSTRATION:1]]</p>","illustrations":[{"index":1,"box":[0.18,0.42,0.62,0.71]}]}]}

Return exactly one entry in "pages" for each of these book pages, in order: ${wanted.join(", ")}. Every one of them must appear, even a page with almost no text; a page you leave out is lost.

${LAYOUT_RULES}

The batch begins inside chapter ${floor}${floorTitle ? ` (${floorTitle.label} — ${floorTitle.title})` : ""}. Its heading is not repeated here, so a page whose heading is not printed belongs to chapter ${floor}.

"chapterStarts" lists each chapter whose heading is printed in these pages, with the book page where it appears.${contextNote}`;
};

export async function extractContentChunk(
    config: AiConfig,
    attachments: ProviderAttachment[],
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
            attachments,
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
        value: coercePages(raw, {
            first: options.first,
            last: options.last,
            maxChapter: options.chapters.length,
            exclude: options.contextPage,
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
        title: titleOf(record.title, 200),
        titleBn: titleOf(record.titleBn, 200),
        coverPages: pageList(record.coverPages, previewedPages),
        frontMatterPages: pageList(record.frontMatterPages, previewedPages),
        tocPages: pageList(record.tocPages, previewedPages),
        junkPages: pageList(record.junkPages, previewedPages),
        contentStartPage: asInt(record.contentStartPage, 1, previewedPages) ?? 1,
        printedOffset: offset,
        chapters,
    };
}

/** A crop narrower or shorter than this is a bad box, not a small picture. */
const MIN_ILLUSTRATION_SIDE = 0.03;
const MAX_ILLUSTRATIONS_PER_PAGE = 8;
const MARKER = /\[\[ILLUSTRATION:(\d+)\]\]/g;

function asFraction(value: unknown) {
    const parsed =
        typeof value === "number"
            ? value
            : typeof value === "string"
              ? Number.parseFloat(value)
              : Number.NaN;
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : null;
}

/**
 * The model may return a box in any corner order and with the edges crossed.
 * Anything off the page, or too thin to hold a picture, is rejected so a
 * guessed box cannot produce a nonsense crop.
 */
export function normalizeBox(value: unknown): IllustrationBox | null {
    if (!Array.isArray(value) || value.length !== 4) return null;
    const parts = value.map(asFraction);
    if (parts.some((part) => part === null)) return null;
    const [a, b, c, d] = parts as number[];

    const box: IllustrationBox = [
        Math.min(a, c),
        Math.min(b, d),
        Math.max(a, c),
        Math.max(b, d),
    ];
    if (box[2] - box[0] < MIN_ILLUSTRATION_SIDE) return null;
    if (box[3] - box[1] < MIN_ILLUSTRATION_SIDE) return null;
    return box;
}

/**
 * Sanitises a page and pairs its `[[ILLUSTRATION:n]]` markers with the boxes
 * the model reported. Markers are renumbered 1…k in reading order, and markers
 * with no usable box are dropped, so the runner can walk the returned list.
 */
export function coercePageBody(record: Record<string, unknown>): PageBody {
    let html = sanitizeBookHtml(asText(record.html));

    const boxes = new Map<number, IllustrationBox>();
    for (const entry of Array.isArray(record.illustrations)
        ? record.illustrations
        : []) {
        if (!entry || typeof entry !== "object") continue;
        const item = entry as Record<string, unknown>;
        const index = asInt(item.index, 1, 99);
        const box = normalizeBox(item.box);
        if (index === null || box === null || boxes.has(index)) continue;
        boxes.set(index, box);
    }

    const illustrations: PageIllustration[] = [];
    const renumbered = new Map<number, number>();
    html = html.replace(MARKER, (_whole, digits: string) => {
        const source = Number.parseInt(digits, 10);
        const box = boxes.get(source);
        if (!box || illustrations.length >= MAX_ILLUSTRATIONS_PER_PAGE) return "";
        let index = renumbered.get(source);
        if (index === undefined) {
            index = illustrations.length + 1;
            renumbered.set(source, index);
            illustrations.push({ index, box });
        }
        return `[[ILLUSTRATION:${index}]]`;
    });

    if (record.skip === true) {
        return {
            skip: true,
            skipReason: titleOf(record.skipReason) || "The page held no text.",
            html: "",
            plainText: "",
            illustrations: [],
        };
    }

    const plainText = plainTextOf(html.replace(MARKER, " "));
    if (!plainText && illustrations.length === 0) {
        return {
            skip: true,
            skipReason: "The page held no readable text.",
            html: "",
            plainText: "",
            illustrations: [],
        };
    }

    return { skip: false, skipReason: "", html, plainText, illustrations };
}

export function coercePages(
    raw: unknown,
    bounds: {
        first: number;
        last: number;
        maxChapter: number;
        exclude?: number | null;
    },
): ChunkContent {
    const record = (raw ?? {}) as Record<string, unknown>;
    const pages: PageContent[] = [];
    const seen = new Set<number>();

    const incoming: { page: Record<string, unknown>; number: number }[] = [];
    for (const entry of Array.isArray(record.pages) ? record.pages : []) {
        if (!entry || typeof entry !== "object") continue;
        const page = entry as Record<string, unknown>;
        const number = asInt(page.page, bounds.first, bounds.last);
        if (number === null || number === bounds.exclude || seen.has(number)) {
            continue;
        }
        seen.add(number);
        incoming.push({ page, number });
    }

    incoming.sort((a, b) => a.number - b.number);
    for (const { page, number } of incoming) {
        pages.push({ page: number, ...coercePageBody(page) });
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

    return { pages, chapterStarts };
}
