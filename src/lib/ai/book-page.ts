import {
    callProvider,
    describeTransportError,
    readJson,
    type AiConfig,
    type ProviderAttachment,
} from "@/lib/ai/provider";
import {
    blocksOf,
    type BookLanguage,
    type ContentBlock,
    type ExtractResult,
} from "@/lib/ai/book-extract";
import { plainTextOf } from "@/lib/books";

export type PageText = {
    skip: boolean;
    skipReason: string;
    blocks: ContentBlock[];
};

/**
 * One page per call: the master exports a chapter's PDF pages to images and
 * uploads them, so there is no chapter detection and nothing to guess.
 */
const PAGE_PROMPT = (options: {
    bookTitle: string;
    chapterTitle: string;
    language: BookLanguage;
}) => `You are transcribing one page of a textbook used in a Bangladeshi school. The image is a scan or a photo of that page, so read the page itself; never guess from memory.

Book: "${options.bookTitle}". Chapter: "${options.chapterTitle}". Page language: ${
    options.language === "EN"
        ? "English"
        : options.language === "MIXED"
          ? "Bangla and English"
          : "Bangla"
}.

Return one JSON object and nothing else:
{"skip":false,"skipReason":"","blocks":[{"kind":"NORMAL","html":"..."}]}

Rules for the text:
- Copy every word exactly. Never translate, correct, summarise, modernise or complete a sentence. Bangla stays Bangla and English stays English.
- One block per paragraph, heading or list item, in reading order from the top of the page.
- "kind" is one of:
  - HEADING — a chapter title, or the largest and boldest heading on the page.
  - SUBHEADING — a smaller bold heading or a section label inside the chapter ("উদাহরণ", "Example 2", "৪.১ সংখ্যার ধারণা").
  - LIST_ITEM — one numbered or bulleted item; keep its number or bullet in the html.
  - NORMAL — body text, worked examples, and anything else.
- Keep inline emphasis, which is most of what a scanned page shows: <strong> for bold, <em> for italic, <u> for underline, <sup> and <sub> for superscripts and subscripts. Use no other tags, and never <h1> to <h6>.
- Drop running heads, the chapter banner repeated on every page, page numbers, margin numbers and watermarks. Do not describe pictures; keep a reference printed in the text ("চিত্র ৩.১", "Figure 4").
- Write a table as one NORMAL block per row, with " | " between cells, in reading order.
- If the page carries no book text — a blank page, an advertisement, a picture only, or something that is not a textbook page at all — return {"skip":true,"skipReason":"a short reason","blocks":[]}.

The page may be upside down or sideways in the photo; read it as printed, not as stored.`;

/** A dense A4 page transcribes to well under this, and the cap bounds a bad reply. */
const PAGE_MAX_TOKENS = 8_000;

export async function extractPageText(
    config: AiConfig,
    attachment: ProviderAttachment,
    options: { bookTitle: string; chapterTitle: string; language: BookLanguage },
): Promise<ExtractResult<PageText>> {
    let call;
    try {
        call = await callProvider(config, {
            prompt: PAGE_PROMPT(options),
            attachment,
            maxTokens: PAGE_MAX_TOKENS,
        });
    } catch (error) {
        return { ok: false, error: describeTransportError(error) };
    }
    if (!call.ok) return call;

    const raw = readJson(call.text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {
            ok: false,
            error: "The AI reply for this page was not valid JSON. Try the page again.",
        };
    }

    return { ok: true, value: coercePageText(raw), tokensUsed: call.tokensUsed };
}

export function coercePageText(raw: unknown): PageText {
    const record = (raw ?? {}) as Record<string, unknown>;
    const skip = record.skip === true;
    // Search and report navigation read plainText, so it is derived here rather
    // than trusted from the model.
    const blocks: ContentBlock[] = skip
        ? []
        : blocksOf(record.blocks, 1, { chapter: 1 });

    return {
        skip,
        skipReason:
            skip && typeof record.skipReason === "string"
                ? plainTextOf(record.skipReason).slice(0, 200)
                : "",
        blocks,
    };
}
