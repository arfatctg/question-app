import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { transferJobRequest } from "@/lib/backup/route-guard";
import { resolveBackupPath } from "@/lib/backup/reader";
import { BACKUP_MIME } from "@/lib/backup/format";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ jobId: string }> };

function contentDisposition(fileName: string) {
  const fallback =
    fileName
      .replace(/[^\x20-\x7e]+/g, "")
      .replace(/["\\]/g, "")
      .trim() || "question-app-backup.qab.jsonl";
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Streams the archive straight off disk — a platform backup can be gigabytes. */
export async function GET(request: Request, context: RouteContext) {
  const { jobId } = await context.params;
  const guard = await transferJobRequest(request, jobId);
  if (!guard.ok) return guard.response;

  const { job } = guard;
  if (job.kind !== "BACKUP" || job.status !== "SUCCEEDED" || !job.filePath) {
    return Response.json({ error: "That backup is not ready to download." }, { status: 404 });
  }

  try {
    const absolute = resolveBackupPath(job.filePath);
    const info = await stat(absolute);
    const fileName = job.fileName ?? "question-app-backup.qab.jsonl";

    return new Response(
      Readable.toWeb(createReadStream(absolute)) as ReadableStream<Uint8Array>,
      {
        headers: {
          "Content-Type": BACKUP_MIME,
          "Content-Disposition": contentDisposition(fileName),
          "Content-Length": String(info.size),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    logger.error("backup.download_failed", error, { jobId });
    return Response.json({ error: "The backup file could not be read." }, { status: 404 });
  }
}
