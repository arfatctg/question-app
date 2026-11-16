import {
    callProvider,
    describeTransportError,
    loadAiConfig,
    readJson,
} from "@/lib/ai/provider";
import { coerceChapterImport, type ImportedChapter } from "@/lib/taxonomy-import";

export type ChapterImportReadRequest = {
    bytes: Buffer | Uint8Array;
    mimeType: string;
    fileName: string;
};

export type ChapterImportReadResult =
    | {
          ok: true;
          chapters: ImportedChapter[];
          provider: string;
          model: string;
          tokensUsed: number | null;
      }
    | { ok: false; error: string };

const PROMPT = `You are reading the contents page (সূচীপত্র) of a Bangladeshi school textbook. List its chapters and lessons exactly as printed.

Return one JSON object and nothing else:
{"chapters":[{"title":"chapter title","titleBn":"বাংলা শিরোনাম","lessons":["first lesson","second lesson"]}]}

Rules:
- One entry per chapter, in printed order. Never translate, merge or reorder.
- Keep the printed language. If a title is written in both Bangla and English, put the English in "title" and the Bangla in "titleBn"; if it is written only in one language, put it in "title" and repeat it in "titleBn" when that language is Bangla.
- Put the numbered sections inside each chapter into "lessons", in printed order, using the same rules for their two titles. Leave "lessons" out when a chapter has none printed.
- Drop page numbers, dotted leaders, running heads, the book title and any preface or index entries.
- Do not invent a chapter or lesson that is not visible. If the image is not a contents page, return {"chapters":[]}.`;

export async function readChapterList(
    request: ChapterImportReadRequest,
): Promise<ChapterImportReadResult> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;

    let text: string;
    let tokensUsed: number | null;
    try {
        const call = await callProvider(config, {
            prompt: PROMPT,
            attachment: request,
        });
        if (!call.ok) {
            return { ok: false, error: call.error };
        }
        text = call.text;
        tokensUsed = call.tokensUsed;
    } catch (error) {
        return { ok: false, error: describeTransportError(error) };
    }

    const value = readJson(text);
    if (value === null) {
        return { ok: false, error: "The AI reply was not valid JSON. Try the image again." };
    }

    const parsed = coerceChapterImport(value);
    if (!parsed.ok) {
        return {
            ok: false,
            error:
                parsed.error === "No chapters were found in this list."
                    ? "The image did not show a chapter list. Try a sharper photo of the contents page."
                    : parsed.error,
        };
    }

    return {
        ok: true,
        chapters: parsed.chapters,
        provider: config.provider,
        model: config.model,
        tokensUsed,
    };
}
