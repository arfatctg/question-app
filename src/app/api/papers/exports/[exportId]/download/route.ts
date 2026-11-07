import { db } from "@/lib/db";
import { readExportFile } from "@/lib/pdf/storage";
import { verifySignedToken, type DownloadTokenPayload } from "@/lib/pdf/tokens";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

function contentDisposition(fileName: string) {
  const fallback =
    fileName
      .replace(/[^\x20-\x7e]+/g, "")
      .replace(/["\\]/g, "")
      .trim() || "question-paper.pdf";
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ exportId: string }> },
) {
  const { exportId } = await params;
  const token = verifySignedToken<DownloadTokenPayload>(
    new URL(request.url).searchParams.get("t"),
  );

  if (!token || token.kind !== "download" || token.exportId !== exportId) {
    return Response.json(
      { error: "This download link is invalid or has expired." },
      { status: 403 },
    );
  }

  const record = await db.paperExport.findUnique({
    where: { id: exportId },
    select: { status: true, storageKey: true, fileName: true },
  });

  if (!record || record.status !== "READY" || !record.storageKey) {
    return Response.json({ error: "This export is not ready." }, { status: 404 });
  }

  try {
    const file = await readExportFile(record.storageKey);
    const fileName = record.fileName ?? "question-paper.pdf";

    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(fileName),
        "Content-Length": String(file.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    logger.error("paper.export_read_failed", error, { exportId });
    return Response.json(
      { error: "The exported file could not be read." },
      { status: 404 },
    );
  }
}
