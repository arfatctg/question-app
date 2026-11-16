import { createRequire } from "node:module";
import path from "node:path";
import type { IllustrationBox } from "@/lib/ai/book-extract";

export type RenderedPage = { page: number; png: Uint8Array };

const DEFAULT_SCALE = 2;
const MAX_PAGES_PER_RENDER = 40;

/**
 * `@napi-rs/canvas` ships a prebuilt native binary, so a host it does not cover
 * makes the import throw. Every function loads it lazily, which keeps extraction
 * working (without pictures) on such a host instead of failing at module load.
 */
function canvasModule() {
    return import("@napi-rs/canvas");
}

let probe: Promise<boolean> | null = null;

/**
 * Base-14 fonts (common in copies without embedded fonts) are drawn from files
 * shipped inside pdfjs-dist. Without this the glyphs come out mirrored.
 */
function standardFontDataUrl() {
    try {
        const require = createRequire(import.meta.url);
        const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
        return `${path.join(root, "standard_fonts")}/`;
    } catch {
        return undefined;
    }
}

/**
 * True when this host can rasterise a PDF. Extraction then stores text without
 * pictures rather than failing.
 */
export function rendererAvailable(): Promise<boolean> {
    probe ??= (async () => {
        try {
            const { createCanvas } = await canvasModule();
            const canvas = createCanvas(8, 8);
            canvas.getContext("2d").fillRect(0, 0, 1, 1);
            await canvas.encode("png");
            await import("pdfjs-dist/legacy/build/pdf.mjs");
            return true;
        } catch {
            return false;
        }
    })();
    return probe;
}

/**
 * Renders the requested 1-indexed pages of a PDF to PNG. The legacy pdfjs build
 * polyfills DOMMatrix/ImageData/Path2D from @napi-rs/canvas and runs its worker
 * in-process on Node, so no worker file is needed.
 */
export async function renderPages(
    pdfBytes: Uint8Array,
    pageNumbers: number[],
    scale = DEFAULT_SCALE,
): Promise<RenderedPage[]> {
    const wanted = [...new Set(pageNumbers)].filter((page) => page > 0);
    if (wanted.length === 0) return [];
    if (wanted.length > MAX_PAGES_PER_RENDER) {
        throw new Error(`Render at most ${MAX_PAGES_PER_RENDER} pages at once.`);
    }

    const { createCanvas } = await canvasModule();
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const document = await pdfjs.getDocument({
        data: new Uint8Array(pdfBytes),
        disableFontFace: true,
        useSystemFonts: false,
        standardFontDataUrl: standardFontDataUrl(),
    }).promise;

    try {
        const rendered: RenderedPage[] = [];
        for (const pageNumber of wanted.sort((a, b) => a - b)) {
            if (pageNumber > document.numPages) continue;
            const page = await document.getPage(pageNumber);
            const viewport = page.getViewport({ scale });
            const canvas = createCanvas(
                Math.ceil(viewport.width),
                Math.ceil(viewport.height),
            );
            const context = canvas.getContext("2d");
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, canvas.width, canvas.height);

            await page.render({
                canvas: canvas as unknown as HTMLCanvasElement,
                canvasContext: context as unknown as CanvasRenderingContext2D,
                viewport,
            }).promise;

            rendered.push({
                page: pageNumber,
                png: new Uint8Array(canvas.toBuffer("image/png")),
            });
            page.cleanup();
        }
        return rendered;
    } finally {
        await document.destroy();
    }
}

/** Cuts one region out of a rendered page (PNG or JPEG) as its own PNG. */
export async function cropImage(
    imageBytes: Uint8Array,
    box: IllustrationBox,
): Promise<Uint8Array> {
    const { createCanvas, loadImage } = await canvasModule();
    const image = await loadImage(Buffer.from(imageBytes));
    const [left, top, right, bottom] = box;

    const x = Math.round(Math.min(left, right) * image.width);
    const y = Math.round(Math.min(top, bottom) * image.height);
    const width = Math.max(1, Math.round(Math.abs(right - left) * image.width));
    const height = Math.max(1, Math.round(Math.abs(bottom - top) * image.height));

    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, x, y, width, height, 0, 0, width, height);

    return new Uint8Array(canvas.toBuffer("image/png"));
}
