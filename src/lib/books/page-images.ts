import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { slicePdfBytes } from "@/lib/books/pdf";
import { renderPages } from "@/lib/books/render";

const run = promisify(execFile);

/** Long edge in pixels. The outline only needs the table of contents to be readable. */
export const OUTLINE_SCALE_TO = 1100;
/** Long edge for content pages: Bangla conjuncts stay legible, ~4.8k tokens a page. */
export const CHUNK_SCALE_TO = 1600;

/** A4 is 8.27 in wide; 1240 px is roughly 150 DPI, which poppler's `-r` matches. */
const A4_WIDTH_PX = 1240;

export type RenderedPage = {
    pageNumber: number;
    bytes: Buffer;
    mimeType: "image/jpeg" | "image/png";
    fileName: string;
};

/**
 * Rasterises pages `first..last` of a PDF, one image per page, and keeps nothing
 * on disk: the slice and the images live in a temp directory that is removed
 * before this returns. `pdftoppm` (poppler) is used when installed; without it
 * the pdfjs renderer draws the same pages, which keeps Windows dev boxes working.
 */
export async function renderPageImages(
    pdfBytes: Uint8Array,
    first: number,
    last: number,
    options: { scaleTo?: number } = {},
): Promise<RenderedPage[]> {
    if (first < 1 || last < first) return [];
    const scaleTo = options.scaleTo ?? CHUNK_SCALE_TO;
    const slice = await slicePdfBytes(pdfBytes, first, last);
    const expected = last - first + 1;

    const jpeg = await pdftoppm(slice, scaleTo);
    if (jpeg) {
        return jpeg.slice(0, expected).map((bytes, index) => ({
            pageNumber: first + index,
            bytes,
            mimeType: "image/jpeg" as const,
            fileName: `page-${first + index}.jpg`,
        }));
    }

    const scale = Math.max(0.5, scaleTo / A4_WIDTH_PX);
    const pages = await renderPages(
        slice,
        Array.from({ length: expected }, (_, index) => index + 1),
        scale,
    );

    return pages.map((page, index) => ({
        pageNumber: first + index,
        bytes: Buffer.from(page.png),
        mimeType: "image/png" as const,
        fileName: `page-${first + index}.png`,
    }));
}

/** JPEG page images from poppler, or `null` when `pdftoppm` is not installed. */
async function pdftoppm(
    slice: Uint8Array,
    scaleTo: number,
): Promise<Buffer[] | null> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "book-pages-"));
    try {
        await writeFile(path.join(dir, "source.pdf"), slice);
        try {
            await run(
                "pdftoppm",
                [
                    "-jpeg",
                    "-scale-to",
                    String(Math.round(scaleTo)),
                    path.join(dir, "source.pdf"),
                    path.join(dir, "page"),
                ],
                { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
            );
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw error;
        }

        const names = (await readdir(dir))
            .filter((name) => name.startsWith("page-") && name.endsWith(".jpg"))
            .sort();
        if (names.length === 0) return null;

        return await Promise.all(
            names.map((name) => readFile(path.join(dir, name))),
        );
    } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}
