import type { GroupItem, GroupKindDef } from "@/lib/group-kinds";
import { groupSample } from "@/lib/ai/generate";
import { readGroupItems } from "@/lib/ai/extract";
import {
    callProvider,
    describeTransportError,
    loadAiConfig,
    readJson,
} from "@/lib/ai/provider";
import { MAX_SECTION_ITEMS, normalizeForCompare } from "@/lib/questions";

/** A section type as the scanner offers it to the model. */
export type PrimaryScanKind = GroupKindDef;

export type PrimaryScanSectionDraft = {
    /** "" when the model could not place the section in a known type. */
    groupKind: string;
    items: GroupItem[];
};

export type PrimaryScanPage = {
    index: number;
    fileName: string;
    mimeType: string;
    key?: string;
    url?: string;
    status: "queued" | "reading" | "done" | "failed";
    itemsFound?: number;
    error?: string;
    provider?: string;
    model?: string;
    tokensUsed?: number | null;
};

export type PrimaryScanOutput = {
    surface: "primary-scan";
    sections: PrimaryScanSectionDraft[];
    allowedKinds: PrimaryScanKind[];
    className: string;
    classNameBn?: string | null;
    subjectName: string;
    subjectNameBn?: string | null;
    classId: string;
    classSubjectId: string;
    pages: PrimaryScanPage[];
    committedSections?: string[];
    committedAt?: string;
};

export type PrimaryScanRequest = {
    bytes: Buffer;
    mimeType: string;
    fileName: string;
    className: string;
    classNameBn?: string | null;
    subjectName: string;
    subjectNameBn?: string | null;
    types: PrimaryScanKind[];
};

export type PrimaryScanResult =
    | {
          ok: true;
          sections: PrimaryScanSectionDraft[];
          provider: string;
          model: string;
          tokensUsed: number | null;
      }
    | { ok: false; error: string; provider?: string; model?: string };

function text(value: unknown) {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
}

function itemKey(item: GroupItem) {
    return `${normalizeForCompare(item.prompt)}|${normalizeForCompare(item.answer ?? "")}`;
}

export function buildPrimaryScanPrompt(types: PrimaryScanKind[]) {
    const offered = types
        .map(
            (def) =>
                `- key "${def.key}" — ${def.labelBn} / ${def.label}: ${
                    def.instructionBn || def.instruction
                }\n  items look like: ${groupSample(def)}`,
        )
        .join("\n");

    return `You are reading a photographed or scanned question paper for classes 1–5 (প্রাথমিক) in Bangladesh. A primary paper is split into named sections such as শব্দার্থ, শূন্যস্থান পূরণ, মিলকরণ or বাক্য রচনা. Divide the page into its printed sections and copy every item exactly as printed. Never translate, correct, rephrase or solve anything.

Return one JSON object and nothing else:
{"sections":[{"groupKind":"<one of the keys below>","items":[{"prompt":"...","answer":"...","verticalMath":{"numbers":["২৬","৩৭"],"operator":"+"},"writingGrid":{"columns":8,"cells":["ক","","গ",""],"headerText":""}}]}]}

Section types this class and subject can use:
${offered || "(none)"}

Rules:
- Match each printed section to ONE key above using its instruction or heading, and put that exact key in "groupKind".
- If a printed section fits no key, still return its items with "groupKind": "".
- Never merge sections that use different keys. If the same key appears twice, return one section holding both groups in printed order.
- One item per printed item. When a section prints one instruction and then a run of words or short phrases separated by commas, spaces or slashes (opposite words, synonyms, meanings, one-word substitution, verb forms), split the run into separate items — one word or phrase each — in printed order.
- An item's "prompt" is only the text the pupil must work on. Never put the section instruction, heading, numbering, marks or a choice note such as "(যেকোনো ৫টি)" / "(any 5)" into "prompt". A sentence or passage to punctuate is one item and keeps its own text only.
- If the items are lettered or numbered inside a section (ক) খ) গ), a) b) c), ১। ২।), return each as its own item and drop the label. Never join two printed items into one prompt.
- Copy prompts, options and answers exactly as printed, in the same script. Bangla stays Bangla and English stays English.
- Never invent, complete or guess an answer. When the paper does not print one, leave "answer" empty.
- MCQ: copy the options in their printed order. Set "correctIndex" to 0, 1, 2 or 3 only when the correct option is visibly ticked, circled, crossed or printed in an answer key. Otherwise set it to -1. Never solve the question.
- Matching: "prompt" is the left-column word and "answer" is the right-column match printed beside it. Leave "answer" empty when the matches are not printed.
- Form or table: "prompt" is the printed field and "answer" is what a pupil writes there.
- Written topics (letter, essay, poem, oral): copy only "prompt" and leave "answer" empty. Return one item per printed topic; when several topics sit under one instruction, split them and keep only each topic's own wording.
- Arithmetic equations with an empty square box (e.g. "খালিঘর পূরণ কর", "৯ + □ = ১৬", "□ + ২৩ = ৩৪"): copy the equation into "prompt" using the square box symbol "□" exactly where each printed empty box sits (leave out "verticalMath").
- Vertical / stacked column arithmetic (e.g. "যোগ ও বিয়োগ কর", two or more numbers stacked vertically with +, −, or × on the left of the bottom row and a horizontal line underneath): include "verticalMath":{"numbers":["২৬","৩৭"],"operator":"+"} (use "+", "-", "×", or "÷" for operator, preserving Bangla/English digits exactly as printed) and put the inline equation like "২৬ + ৩৭" in "prompt". Omit "verticalMath" for normal horizontal equations.
- Play/Nursery worksheet box grids:
  - Empty writing box grid (e.g. "স্বরবর্ণগুলো লিখ (অ - ঔ)", "ব্যঞ্জনবর্ণগুলো লিখ (ক - ঁ)", "১-৩০ পর্যন্ত লিখ", "Write Capital letters (A-Z)", "Write small letters (a-z)"): return ONE item whose "prompt" is the task wording (e.g. "স্বরবর্ণগুলো লিখ (অ - ঔ) পর্যন্ত।") and include "writingGrid":{"columns":<boxes per row>,"cells":["","",...]} with one empty string "" per printed empty box.
  - Fill-in-the-gaps grid (a bordered table alternating pre-filled letters/numbers and empty boxes, e.g. "খালিঘর পূরণ কর", "Fill in the gaps (a-z)"): return ONE item with "writingGrid":{"columns":<columns>,"cells":["ক","","গ","","ঙ",""...]} putting printed cell text in its position and "" for each blank cell.
  - Rearrange / unjumble box (a full-width top row with scrambled letters/numbers above empty boxes, e.g. "এলোমেলো বর্ণগুলো সাজিয়ে লিখ", "এলোমেলো সংখ্যাগুলো সাজিয়ে লিখ"): return ONE item with "writingGrid":{"columns":<boxes per row>,"headerText":"<exact scrambled text from top row>","cells":["","",...]} with one "" per empty answer box below.
  - Omit "writingGrid" for all other non-grid items.
- Line matching ("দাগ টেনে মিল কর" / "বামপাশ ও ডানপাশ মিল কর"): return each left-column item as "prompt" and its matching right-column item as "answer" (if same value, put the same value in "answer").
- Skip school names, student details, page headers, time limits, marks and the section headings themselves.
- Keep references to pictures ("চিত্র-১"). Do not describe the pictures.
- Use plain text; <sub> and <sup> may be used.
- At most 200 items on the page.
- If no items are visible, return {"sections":[]}.`;
}

export function readPrimaryScanSections(
    value: unknown,
    types: PrimaryScanKind[],
): PrimaryScanSectionDraft[] {
    const parsed = typeof value === "string" ? readJson(value) : value;
    const list = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === "object" &&
            Array.isArray((parsed as { sections?: unknown }).sections)
          ? (parsed as { sections: unknown[] }).sections
          : [];
    if (list.length === 0) return [];

    const byKey = new Map(types.map((type) => [type.key, type]));
    const byLabel = new Map<string, PrimaryScanKind>();
    for (const type of types) {
        byLabel.set(normalizeForCompare(type.label), type);
        byLabel.set(normalizeForCompare(type.labelBn), type);
    }
    const unplaced: GroupKindDef = {
        key: "",
        label: "",
        labelBn: "",
        instruction: "",
        instructionBn: "",
        shape: "pair",
        perItemMarks: 1,
        defaultChoose: 0,
    };

    const parsedSections: PrimaryScanSectionDraft[] = [];
    for (const raw of list.slice(0, 60)) {
        if (!raw || typeof raw !== "object") continue;
        const record = raw as Record<string, unknown>;
        const reference = text(
            record.groupKind ?? record.kind ?? record.section ?? record.type,
        );
        const def =
            byKey.get(reference) ??
            byLabel.get(normalizeForCompare(reference));
        const items = readGroupItems(record, def ?? unplaced, MAX_SECTION_ITEMS, {
            keepUnmarked: true,
        });
        if (items.length === 0) continue;
        parsedSections.push({ groupKind: def?.key ?? "", items });
    }

    return mergePrimaryScanSections([], parsedSections);
}

export function mergePrimaryScanSections(
    existing: PrimaryScanSectionDraft[],
    incoming: PrimaryScanSectionDraft[],
): PrimaryScanSectionDraft[] {
    const merged = new Map<string, PrimaryScanSectionDraft>();

    for (const section of [...existing, ...incoming]) {
        if (!Array.isArray(section.items)) continue;
        const target = merged.get(section.groupKind) ?? {
            groupKind: section.groupKind,
            items: [],
        };
        const seen = new Set(target.items.map(itemKey));

        for (const item of section.items) {
            const key = itemKey(item);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            target.items.push(item);
            if (target.items.length >= MAX_SECTION_ITEMS) break;
        }
        merged.set(section.groupKind, target);
    }

    return [...merged.values()].filter((section) => section.items.length > 0);
}

export function derivePrimaryScanStatus(
    pages: PrimaryScanPage[],
): "PROCESSING" | "SUCCEEDED" | "FAILED" {
    if (pages.length === 0) return "PROCESSING";
    if (pages.some((page) => page.status === "reading" || page.status === "queued")) {
        return "PROCESSING";
    }
    if (pages.some((page) => (page.itemsFound ?? 0) > 0)) return "SUCCEEDED";
    return "FAILED";
}

export async function extractPrimaryScanSections(
    request: PrimaryScanRequest,
): Promise<PrimaryScanResult> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error };

    const { config } = loaded;

    const basePrompt = buildPrimaryScanPrompt(request.types);
    const retryNote =
        '\n\nCRITICAL: Return ONLY one valid RFC 8259 JSON object matching {"sections":[...]} with no prose or markdown fences. Escape every backslash inside strings as \\\\ and every internal double quote as \\".';
    const prompts = [basePrompt, `${basePrompt}${retryNote}`];

    let lastError =
        "The AI reply was not valid JSON. Try the page again, or add the items by hand.";

    for (let attempt = 0; attempt < prompts.length; attempt += 1) {
        let reply: string;
        let tokensUsed: number | null;
        try {
            const call = await callProvider(config, {
                prompt: prompts[attempt],
                attachment: {
                    bytes: request.bytes,
                    mimeType: request.mimeType,
                    fileName: request.fileName,
                },
            });
            if (!call.ok) {
                lastError = call.error;
                if (attempt === 0 && /empty reply/i.test(call.error)) continue;
                return {
                    ok: false,
                    error: call.error,
                    provider: config.provider,
                    model: config.model,
                };
            }
            reply = call.text;
            tokensUsed = call.tokensUsed;
        } catch (error) {
            return {
                ok: false,
                error: describeTransportError(error),
                provider: config.provider,
                model: config.model,
            };
        }

        const parsed = readJson(reply);
        const hasSections =
            Array.isArray(parsed) ||
            (parsed &&
                typeof parsed === "object" &&
                Array.isArray((parsed as { sections?: unknown }).sections));
        if (hasSections) {
            return {
                ok: true,
                sections: readPrimaryScanSections(parsed, request.types),
                provider: config.provider,
                model: config.model,
                tokensUsed,
            };
        }

        lastError =
            "The AI reply was not valid JSON. Try the page again, or add the items by hand.";
    }

    return {
        ok: false,
        error: lastError,
        provider: config.provider,
        model: config.model,
    };
}
