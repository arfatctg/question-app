import {
    callProvider,
    describeTransportError,
    readJson,
    type AiConfig,
    type ProviderAttachment,
} from "@/lib/ai/provider";
import {
    LAYOUT_RULES,
    coercePageBody,
    type BookLanguage,
    type ExtractResult,
    type PageBody,
} from "@/lib/ai/book-extract";

/**
 * One page per call: the master uploads a photo or a rendered page, so there is
 * no chapter detection and nothing to guess.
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
{"skip":false,"skipReason":"","html":"<p>…</p>","illustrations":[{"index":1,"box":[0.18,0.42,0.62,0.71]}]}

${LAYOUT_RULES}

The image is the page: an illustration box is a fraction of the image exactly as it is stored, even when the printed text looked rotated to you.

If the page carries no book text — a blank page, an advertisement, the cover, a picture only, or something that is not a textbook page at all — return {"skip":true,"skipReason":"a short reason","html":"","illustrations":[]}.`;

/** A dense A4 page transcribes to well under this, and the cap bounds a bad reply. */
const PAGE_MAX_TOKENS = 8_000;

export async function extractPage(
    config: AiConfig,
    attachment: ProviderAttachment,
    options: { bookTitle: string; chapterTitle: string; language: BookLanguage },
): Promise<ExtractResult<PageBody>> {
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

    return {
        ok: true,
        value: coercePageBody(raw as Record<string, unknown>),
        tokensUsed: call.tokensUsed,
    };
}
