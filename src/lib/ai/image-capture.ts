/**
 * Helpers for the "Have image" scan: a page is read by a model that maps each
 * picture to a marker inside the question text plus a box on the page, and the
 * server crops that box later. Kept free of `extract.ts` imports so the extractor
 * can use it without a cycle.
 */

const CAPTURE_MODELS: Record<string, string> = {
    openrouter: "google/gemini-3.1-flash-image",
    anthropic: "claude-sonnet-4-6",
};

/** The model that reads pages when the user asks for pictures, or null. */
export function imageCaptureModel(provider: string): string | null {
    return CAPTURE_MODELS[provider.trim().toLowerCase()] ?? null;
}

const ENHANCE_MODELS: Record<string, string> = {
    openrouter: "google/gemini-3.1-flash-image",
};

/**
 * The model that redraws a crop, or null when the provider cannot return an
 * image. Only providers whose chat endpoint accepts `modalities` belong here;
 * the caller falls back to the plain crop when this is null.
 */
export function imageEnhanceModel(provider: string): string | null {
    return ENHANCE_MODELS[provider.trim().toLowerCase()] ?? null;
}

/** Sent with each crop so the picture comes back clean instead of a photo. */
export const IMAGE_ENHANCE_PROMPT = `Extract and crop only the main visual subject(s) (whether one or multiple diagrams, illustrations, charts, or objects) from the provided image, removing all unrelated background clutter, surrounding text, page edges, margins, noise, and shadows. Place the cropped subject(s) cleanly on a pure, solid white background with balanced spacing and alignment. Redraw and enhance the visual elements cleanly with crisp, sharp, high-contrast lines, smooth curves, clear shapes, and accurate details while preserving the exact original meaning, proportions, and structure. Convert any existing labels, numbers, symbols, or text (whether in Bangla, English, or any other language) into clean, legible, sharp, high-contrast typed text with accurate spelling and proper alignment. Do not add new information or alter the intended meaning.`;

export const IMAGE_CAPTURE_PROMPT = `
The page may contain pictures — diagrams, charts, maps, tables or photographs — that a question depends on. When that happens:
- In "stem", put a marker "[[IMG1]]" (then "[[IMG2]]", up to 4) exactly where the picture sits on the page relative to the text: before the text when the picture is above it, between two lines when it sits between them, after the text when it is below. Put the marker on its own line when the picture sits between paragraphs.
- On that same question, add an "images" array with one entry per marker: "images":[{"ref":"IMG1","box":{"x":0.12,"y":0.31,"w":0.55,"h":0.18}}]. x, y, w and h are fractions of the whole page from 0 to 1, measured from the page's top-left corner. The box must tightly cover the picture itself, never the question text around it.
- Only include pictures that the question needs, and only pictures printed on this page. Never describe, redraw or transcribe a picture.
- A question with no picture gets no marker and no "images" array.`;

export type DraftImage = {
    ref: string;
    /** Normalised [left, top, right, bottom] on the page. */
    box: [number, number, number, number];
};

const MARKER = /\[\[\s*img\s*:?\s*([a-z0-9]+)\s*\]\]/gi;
const MIN_SIDE = 0.02;
const MAX_IMAGES = 4;

function markerRef(value: string) {
    return value.trim().toUpperCase().replace(/^IMG/, "");
}

function isUnit(value: number) {
    return Number.isFinite(value) && value >= 0 && value <= 1;
}

function readBox(value: unknown): DraftImage["box"] | null {
    if (Array.isArray(value)) {
        if (value.length < 4) return null;
        const [x, y, w, h] = value;
        if (typeof x !== "number" || typeof y !== "number") return null;
        if (typeof w !== "number" || typeof h !== "number") return null;
        return normaliseBox(x, y, w, h);
    }
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const x = record.x;
    const y = record.y;
    const w = record.w;
    const h = record.h;
    if (
        typeof x !== "number" ||
        typeof y !== "number" ||
        typeof w !== "number" ||
        typeof h !== "number"
    ) {
        return null;
    }
    return normaliseBox(x, y, w, h);
}

function normaliseBox(
    x: number,
    y: number,
    w: number,
    h: number,
): DraftImage["box"] | null {
    if (![x, y, w, h].every(Number.isFinite)) return null;

    // Some replies use 0–100 percentages instead of 0–1 fractions.
    if (![x, y, w, h].every(isUnit)) {
        if ([x, y, w, h].every((value) => value >= 0 && value <= 100)) {
            x /= 100;
            y /= 100;
            w /= 100;
            h /= 100;
        } else {
            return null;
        }
    }

    if (w < MIN_SIDE || h < MIN_SIDE) return null;
    if (x >= 1 || y >= 1) return null;

    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(1, x + w);
    const bottom = Math.min(1, y + h);
    if (right - left < MIN_SIDE || bottom - top < MIN_SIDE) return null;

    return [
        Number(left.toFixed(4)),
        Number(top.toFixed(4)),
        Number(right.toFixed(4)),
        Number(bottom.toFixed(4)),
    ];
}

export function readDraftImages(value: unknown): DraftImage[] {
    if (!Array.isArray(value)) return [];
    const images: DraftImage[] = [];
    for (const raw of value) {
        if (!raw || typeof raw !== "object") continue;
        const record = raw as Record<string, unknown>;
        const box = readBox(record.box ?? record.bbox ?? record);
        if (!box) continue;
        const ref = markerRef(
            typeof record.ref === "string" ? record.ref : String(images.length + 1),
        );
        if (!ref) continue;
        images.push({ ref, box });
        if (images.length >= MAX_IMAGES) break;
    }
    return images;
}

export type DraftImageGroup = { refs: string[]; box: DraftImage["box"] };

/** Two pictures this close on the page are one picture printed in panels. */
const SAME_ROW_OVERLAP = 0.5;
const SAME_ROW_GAP = 0.15;

function sameRow(a: DraftImage["box"], b: DraftImage["box"]) {
    const overlap = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    const shorter = Math.min(a[3] - a[1], b[3] - b[1]);
    if (shorter <= 0 || overlap / shorter < SAME_ROW_OVERLAP) return false;

    const gap = Math.max(a[0], b[0]) - Math.min(a[2], b[2]);
    return gap <= SAME_ROW_GAP;
}

/**
 * Joins pictures printed side by side on one row into a single landscape crop,
 * so the question keeps one picture instead of two stacked halves. Pictures that
 * are stacked or far apart stay separate.
 */
export function groupRowImages(images: DraftImage[]): DraftImageGroup[] {
    const groups: DraftImageGroup[] = [];
    for (const image of images) {
        const group = groups.find((entry) => sameRow(entry.box, image.box));
        if (!group) {
            groups.push({ refs: [image.ref], box: [...image.box] });
            continue;
        }
        group.refs.push(image.ref);
        group.box = [
            Math.min(group.box[0], image.box[0]),
            Math.min(group.box[1], image.box[1]),
            Math.max(group.box[2], image.box[2]),
            Math.max(group.box[3], image.box[3]),
        ];
    }
    return groups;
}

function imageHtml(url: string) {
    return `<img src="${url}" alt="">`;
}

/**
 * Puts each cropped picture where its marker sits in the stem. A picture whose
 * marker the model left out goes to the top, and every unmatched marker is
 * removed so no bracket text reaches the reviewer.
 */
export function placeImages(
    stem: string,
    images: { ref: string; url: string }[],
): string {
    const byRef = new Map<string, string>();
    for (const image of images) byRef.set(markerRef(image.ref), image.url);

    const used = new Set<string>();
    const placed = stem.replace(MARKER, (_match, rawRef: string) => {
        const ref = markerRef(rawRef);
        const url = byRef.get(ref);
        if (!url) return "";
        used.add(ref);
        return imageHtml(url);
    });

    const missing = images.filter((image) => !used.has(markerRef(image.ref)));
    const leading = missing.map((image) => imageHtml(image.url)).join("");
    return (leading + placed).replace(MARKER, "");
}

export function stripImageMarkers(stem: string) {
    return stem.replace(MARKER, "").trim();
}
