import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { bookSourceKey } from "@/lib/storage";
import { MAX_BOOK_PAGES } from "@/lib/books/chunking";

export async function readSourceBytes(bookId: string): Promise<Uint8Array> {
  return readKeyBytes(bookSourceKey(bookId));
}

/** Reads a stored PDF by the key recorded on its job or chapter. */
export async function readKeyBytes(key: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path.join(process.cwd(), key)));
}

export async function readPdfInfo(
  bytes: Uint8Array,
): Promise<{ ok: true; pageCount: number } | { ok: false; error: string }> {
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/encrypt/i.test(message)) {
      return {
        ok: false,
        error: "That PDF is password-protected. Remove the password and try again.",
      };
    }
    return { ok: false, error: "That file could not be read as a PDF." };
  }

  const pageCount = document.getPageCount();
  if (pageCount === 0) return { ok: false, error: "That PDF has no pages." };
  if (pageCount > MAX_BOOK_PAGES) {
    return {
      ok: false,
      error: `Books are limited to ${MAX_BOOK_PAGES} pages; this one has ${pageCount}.`,
    };
  }
  return { ok: true, pageCount };
}

/** Returns just `from`..`to` (1-indexed, inclusive) so one chunk fits the provider call. */
export async function slicePdfBytes(
  bytes: Uint8Array,
  from: number,
  to: number,
): Promise<Uint8Array> {
  const source = await PDFDocument.load(bytes, { updateMetadata: false });
  const total = source.getPageCount();
  const start = Math.max(1, from);
  const end = Math.min(total, to);
  const indexes: number[] = [];
  for (let page = start; page <= end; page += 1) indexes.push(page - 1);

  const slice = await PDFDocument.create();
  const pages = await slice.copyPages(source, indexes);
  for (const page of pages) slice.addPage(page);
  return slice.save();
}
