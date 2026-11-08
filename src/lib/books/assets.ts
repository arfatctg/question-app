import { randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Served by Next's static handler, same as question media. */
const BOOK_ASSET_ROOT = path.join(process.cwd(), "public", "uploads", "books");

function safeSegment(value: string) {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) {
        throw new Error("Unsafe book asset path.");
    }
    return value;
}

function assetDir(bookId: string, pageId: string) {
    return path.join(
        BOOK_ASSET_ROOT,
        safeSegment(bookId),
        safeSegment(pageId),
    );
}

/**
 * Stores one image for a page and returns its public URL. Names are unique, so
 * a replacement never fights a browser cache holding the old crop.
 */
export async function storePageImage(
    bookId: string,
    pageId: string,
    bytes: Uint8Array,
    extension = "png",
) {
    if (!/^(png|jpg|webp)$/.test(extension)) {
        throw new Error("Unsupported page image type.");
    }
    const dir = assetDir(bookId, pageId);
    await mkdir(dir, { recursive: true });
    const name = `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${extension}`;
    await writeFile(path.join(dir, name), bytes);
    return `/uploads/books/${bookId}/${pageId}/${name}`;
}

export async function deletePageAssets(bookId: string, pageId: string) {
    await rm(assetDir(bookId, pageId), { recursive: true, force: true });
}

/** An image dropped into a page by hand, kept apart from cropped illustrations. */
export async function storeInlineImage(
    bookId: string,
    bytes: Uint8Array,
    extension = "png",
) {
    if (!/^(png|jpg|webp)$/.test(extension)) {
        throw new Error("Unsupported page image type.");
    }
    const dir = path.join(BOOK_ASSET_ROOT, safeSegment(bookId), "inline");
    await mkdir(dir, { recursive: true });
    const name = `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${extension}`;
    await writeFile(path.join(dir, name), bytes);
    return `/uploads/books/${bookId}/inline/${name}`;
}

/** Removes every file a book owns: illustrations and inline images alike. */
export async function deleteBookAssets(bookId: string) {
    await rm(path.join(BOOK_ASSET_ROOT, safeSegment(bookId)), {
        recursive: true,
        force: true,
    });
}
