import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export const SUPPORT_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per file
export const SUPPORT_MAX_FILES_PER_MESSAGE = 5;

export const SUPPORT_ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

type VerifiedFileType = {
  mimeType: string;
  extension: "png" | "jpg" | "webp" | "gif" | "pdf";
};

/**
 * Inspects actual file magic bytes so spoofed extensions or Content-Types
 * (e.g. HTML, SVG, scripts, executables) are rejected before touching disk.
 */
export function detectSafeSupportFileType(
  bytes: Uint8Array,
): VerifiedFileType | null {
  if (bytes.length < 8) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: "image/png", extension: "png" };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mimeType: "image/gif", extension: "gif" };
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", extension: "webp" };
  }

  // PDF: %PDF-
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { mimeType: "application/pdf", extension: "pdf" };
  }

  return null;
}

export function sanitizeDisplayFileName(rawName: string): string {
  const base = path.basename(rawName || "attachment")
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, "_")
    .trim();
  if (!base) return "attachment";
  return base.slice(0, 120);
}

const SUPPORT_UPLOAD_ROOT = path.join(
  process.cwd(),
  "public",
  "uploads",
  "support",
);

export async function storeSupportAttachment(
  scopeFolder: string,
  bytes: Uint8Array,
  extension: VerifiedFileType["extension"],
): Promise<string> {
  if (!/^[A-Za-z0-9_-]+$/.test(scopeFolder)) {
    throw new Error("Invalid upload scope.");
  }
  const dir = path.join(SUPPORT_UPLOAD_ROOT, scopeFolder);
  await mkdir(dir, { recursive: true });
  const fileName = `${Date.now().toString(36)}-${randomBytes(10).toString("hex")}.${extension}`;
  await writeFile(path.join(dir, fileName), bytes);
  return `/uploads/support/${scopeFolder}/${fileName}`;
}
