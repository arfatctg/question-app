import { readFile } from "node:fs/promises";
import path from "node:path";

// Next snapshots public/ when the server boots, so a file written to
// public/uploads afterwards is never matched by its static handler. This route
// reads the same files from disk, which keeps every stored /uploads/... URL
// working without a restart.
export const dynamic = "force-dynamic";

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");

const FOLDERS = new Set([
  "questions",
  "extractions",
  "institutions",
  "platform",
  "books",
  "support",
]);

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
};

function notFound() {
  return new Response("Not found", { status: 404 });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await params;
  if (segments.length < 2) return notFound();
  if (!FOLDERS.has(segments[0])) return notFound();
  if (segments.some((segment) => !SEGMENT.test(segment))) return notFound();

  const extension = segments[segments.length - 1].split(".").pop() ?? "";
  const contentType = CONTENT_TYPES[extension.toLowerCase()];
  if (!contentType) return notFound();

  try {
    const bytes = await readFile(path.join(UPLOAD_ROOT, ...segments));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": contentType,
        "content-length": String(bytes.byteLength),
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return notFound();
  }
}
