import crypto from "node:crypto";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour

function secretKey() {
  return (
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    "student-scan-fallback-secret"
  );
}

export function sanitizeSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "");
}

export function createScanSessionToken(
  sessionId: string,
  institutionId: string,
): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = `${sessionId}.${institutionId}.${exp}`;
  const sig = crypto
    .createHmac("sha256", secretKey())
    .update(payload)
    .digest("hex");
  return Buffer.from(`${payload}.${sig}`).toString("base64url");
}

export function verifyScanSessionToken(
  sessionId: string,
  token: string,
): { ok: true; institutionId: string } | { ok: false } {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const parts = decoded.split(".");
    if (parts.length !== 4) return { ok: false };
    const [sid, institutionId, expStr, sig] = parts;
    if (sid !== sessionId) return { ok: false };
    const exp = Number.parseInt(expStr, 10);
    if (!Number.isFinite(exp) || Date.now() > exp) return { ok: false };

    const expected = crypto
      .createHmac("sha256", secretKey())
      .update(`${sid}.${institutionId}.${expStr}`)
      .digest("hex");
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false };
    }
    return { ok: true, institutionId };
  } catch {
    return { ok: false };
  }
}

function sessionDir(sessionId: string) {
  const safe = sanitizeSegment(sessionId);
  return path.join(process.cwd(), "storage", "student-scans", safe);
}

export async function saveScanPhoto(
  sessionId: string,
  file: File,
): Promise<string> {
  const dir = sessionDir(sessionId);
  await mkdir(dir, { recursive: true });
  const ext = path.extname(file.name).toLowerCase() || ".jpg";
  const safeExt = /\.(png|jpe?g|webp|gif)$/i.test(ext) ? ext : ".jpg";
  const fileName = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}${safeExt}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, fileName), bytes);
  return fileName;
}

export async function listScanPhotos(sessionId: string): Promise<string[]> {
  const dir = sessionDir(sessionId);
  try {
    const entries = await readdir(dir);
    return entries
      .filter((name) => /\.(png|jpe?g|webp|gif)$/i.test(name))
      .sort();
  } catch {
    return [];
  }
}

export async function readScanPhotoBytes(
  sessionId: string,
  fileName: string,
): Promise<{ bytes: Buffer; mimeType: string } | null> {
  const safeName = path.basename(fileName);
  const full = path.join(sessionDir(sessionId), safeName);
  try {
    const bytes = await readFile(full);
    const ext = path.extname(safeName).toLowerCase();
    const mimeType =
      ext === ".png"
        ? "image/png"
        : ext === ".webp"
          ? "image/webp"
          : ext === ".gif"
            ? "image/gif"
            : "image/jpeg";
    return { bytes, mimeType };
  } catch {
    return null;
  }
}

export async function deleteScanPhoto(
  sessionId: string,
  fileName: string,
): Promise<void> {
  const safeName = path.basename(fileName);
  const full = path.join(sessionDir(sessionId), safeName);
  await unlink(full).catch(() => undefined);
}
