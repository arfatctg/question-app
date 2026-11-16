import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Textbook PDFs are far larger than question attachments. */
export const MAX_BOOK_SOURCE_BYTES = 120 * 1024 * 1024;

/** One scanned textbook page at 300 DPI. */
export const MAX_PAGE_IMAGE_BYTES = 15 * 1024 * 1024;

const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

const FILE_TYPES: Record<string, string> = {
  ...IMAGE_TYPES,
  "application/pdf": "pdf",
};

function startsWith(bytes: Uint8Array, signature: number[]) {
  return signature.every((value, index) => bytes[index] === value);
}

/**
 * Images a page-image upload may carry. GIF is excluded on purpose: the vision
 * models served by OpenRouter accept PNG, JPEG and WebP, and a GIF page would
 * only fail later inside the provider.
 */
export function isPageImage(mimeType: string, bytes: Uint8Array) {
  if (mimeType !== "image/png" && mimeType !== "image/jpeg" && mimeType !== "image/webp") {
    return false;
  }
  return matchesSignature(mimeType, bytes);
}

function matchesSignature(mimeType: string, bytes: Uint8Array) {
  switch (mimeType) {
    case "image/png":
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]);
    case "image/jpeg":
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case "image/gif":
      return startsWith(bytes, [0x47, 0x49, 0x46, 0x38]);
    case "image/webp":
      return (
        startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    case "application/pdf":
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46]);
    default:
      return false;
  }
}

export type StoredFile = {
  key: string;
  url: string;
  mimeType: string;
  size: number;
  checksum: string;
};

const IMPORT_EXTENSIONS: Record<string, { signature?: number[] }> = {
  csv: {},
  xlsx: { signature: [0x50, 0x4b, 0x03, 0x04] },
};

/** Spreadsheets are kept out of `public/`: they are records, not assets. */
export async function storeImportFile(
  file: File,
): Promise<{ ok: true; file: StoredFile } | { ok: false; error: string }> {
  if (!file || file.size === 0) {
    return { ok: false, error: "Choose a file to import." };
  }
  if (file.size > 8 * 1024 * 1024) {
    return { ok: false, error: "Import files must be 8 MB or smaller." };
  }

  const extension = file.name.toLowerCase().split(".").pop() ?? "";
  const rule = IMPORT_EXTENSIONS[extension];
  if (!rule) return { ok: false, error: "Upload a .csv or .xlsx file." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (rule.signature && !startsWith(bytes, rule.signature)) {
    return { ok: false, error: "That file is not a valid .xlsx workbook." };
  }

  const name = `${Date.now().toString(36)}-${randomBytes(8).toString("hex")}.${extension}`;
  const relativeDir = path.join("storage", "imports");
  const absoluteDir = path.join(process.cwd(), relativeDir);
  await mkdir(absoluteDir, { recursive: true });
  await writeFile(path.join(absoluteDir, name), bytes);

  const key = `${relativeDir.replaceAll("\\", "/")}/${name}`;
  return {
    ok: true,
    file: {
      key,
      url: "",
      mimeType:
        extension === "csv"
          ? "text/csv"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: file.size,
      checksum: createHash("sha256").update(bytes).digest("hex"),
    },
  };
}

export async function storeUpload(
  file: File,
  folder: "questions" | "extractions" | "institutions" | "platform",
  options: { allowPdf?: boolean; maxBytes?: number } = {},
): Promise<{ ok: true; file: StoredFile } | { ok: false; error: string }> {
  if (!file || file.size === 0) {
    return { ok: false, error: "Choose a file to upload." };
  }
  const maxBytes = options.maxBytes ?? MAX_UPLOAD_BYTES;
  if (file.size > maxBytes) {
    const limitMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
    return { ok: false, error: `Files must be ${limitMb} MB or smaller.` };
  }

  const extension = (options.allowPdf ? FILE_TYPES : IMAGE_TYPES)[file.type];
  if (!extension) {
    return {
      ok: false,
      error: options.allowPdf
        ? "Upload a PNG, JPEG, WebP, GIF or PDF file."
        : "Upload a PNG, JPEG, WebP or GIF image.",
    };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!matchesSignature(file.type, bytes)) {
    return { ok: false, error: "That file does not look like a valid file of its type." };
  }

  const name = `${Date.now().toString(36)}-${randomBytes(8).toString("hex")}.${extension}`;
  const relativeDir = path.join("uploads", folder);
  const absoluteDir = path.join(process.cwd(), "public", relativeDir);
  await mkdir(absoluteDir, { recursive: true });
  await writeFile(path.join(absoluteDir, name), bytes);

  const key = `${relativeDir.replaceAll("\\", "/")}/${name}`;
  return {
    ok: true,
    file: {
      key,
      url: `/${key}`,
      mimeType: file.type,
      size: file.size,
      checksum: createHash("sha256").update(bytes).digest("hex"),
    },
  };
}

/** Textbook sources are private records, never web-served assets. */
export function bookSourceKey(bookId: string) {
  return `storage/books/${bookId}/source.pdf`;
}

export function bookSourcePath(bookId: string) {
  return path.join(process.cwd(), "storage", "books", bookId, "source.pdf");
}

/** A PDF uploaded for one chapter, kept beside the whole-book source. */
export function bookChapterSourcePath(bookId: string, chapterId: string) {
  return path.join(
    process.cwd(),
    "storage",
    "books",
    bookId,
    "chapters",
    `${chapterId}.pdf`,
  );
}

export function bookChapterSourceKey(bookId: string, chapterId: string) {
  return `storage/books/${bookId}/chapters/${chapterId}.pdf`;
}

class SourceTooLargeError extends Error {}

/**
 * Streams an upload straight to disk so a 100 MB textbook never has to sit in
 * memory as a Buffer.
 */
export async function storeBookSource(
  bookId: string,
  body: ReadableStream<Uint8Array>,
  maxBytes = MAX_BOOK_SOURCE_BYTES,
): Promise<
  { ok: true; size: number; checksum: string } | { ok: false; error: string }
> {
  return storePdfSource(bookSourcePath(bookId), body, maxBytes);
}

export async function storeChapterSource(
  bookId: string,
  chapterId: string,
  body: ReadableStream<Uint8Array>,
  maxBytes = MAX_BOOK_SOURCE_BYTES,
): Promise<
  { ok: true; size: number; checksum: string } | { ok: false; error: string }
> {
  return storePdfSource(
    bookChapterSourcePath(bookId, chapterId),
    body,
    maxBytes,
  );
}

async function storePdfSource(
  target: string,
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<
  { ok: true; size: number; checksum: string } | { ok: false; error: string }
> {
  await mkdir(path.dirname(target), { recursive: true });

  const hash = createHash("sha256");
  let size = 0;
  let head = "";

  const inspect = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > maxBytes) {
        callback(new SourceTooLargeError());
        return;
      }
      if (head.length < 5) head += chunk.subarray(0, 5).toString("latin1");
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]),
      inspect,
      createWriteStream(target),
    );
  } catch (error) {
    await rm(target, { force: true });
    if (error instanceof SourceTooLargeError) {
      const limitMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
      return { ok: false, error: `Textbooks must be ${limitMb} MB or smaller.` };
    }
    return { ok: false, error: "The upload could not be saved." };
  }

  if (!head.startsWith("%PDF")) {
    await rm(target, { force: true });
    return { ok: false, error: "That file is not a PDF." };
  }
  if (size === 0) {
    await rm(target, { force: true });
    return { ok: false, error: "The uploaded file was empty." };
  }

  return { ok: true, size, checksum: hash.digest("hex") };
}

export function readBookSource(
  bookId: string,
): NodeJS.ReadableStream {
  return createReadStream(bookSourcePath(bookId));
}

export async function deleteBookSource(bookId: string) {
  await rm(path.dirname(bookSourcePath(bookId)), {
    recursive: true,
    force: true,
  });
}

/** Removes one stored PDF by the key a job recorded, leaving the rest alone. */
export async function deleteStoredPdf(key: string) {
  await rm(path.join(process.cwd(), key), { force: true });
}
