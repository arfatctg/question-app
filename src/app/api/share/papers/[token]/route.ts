import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  contentDisposition,
  safeFileName,
} from "@/lib/pdf/file-name";
import {
  defaultPrintOptions,
  effectivePrintOrientation,
  normalizePrintOptions,
  printOptionsToQuery,
} from "@/lib/pdf/print-options";
import { renderPaperPdf } from "@/lib/pdf/render";
import { createSignedToken } from "@/lib/pdf/tokens";
import {
  checkRateLimit,
  RATE_LIMITS,
  retryAfterSeconds,
} from "@/lib/rate-limit";
import { resolveBaseUrl } from "@/lib/request-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRINT_TOKEN_TTL_SECONDS = 3 * 60;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;

  const paper = await db.paper.findFirst({
    where: { shareToken: token, deletedAt: null },
    select: { id: true, title: true, status: true, shareOptions: true },
  });

  if (!paper) {
    return Response.json(
      { error: "This link is no longer available." },
      { status: 404 },
    );
  }

  const limit = checkRateLimit(`share-pdf:${token}`, RATE_LIMITS.sharePdf);
  if (!limit.ok) {
    return Response.json(
      { error: "Too many downloads. Try again in a minute." },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSeconds(limit)) },
      },
    );
  }

  const options = normalizePrintOptions(paper.shareOptions, {
    ...defaultPrintOptions,
    watermark: paper.status !== "FINALIZED",
  });

  try {
    const printToken = createSignedToken(
      {
        kind: "print",
        paperId: paper.id,
        versionId: null,
        options,
      },
      PRINT_TOKEN_TTL_SECONDS,
    );
    const url = `${await resolveBaseUrl()}/papers/${paper.id}/preview?pdf=1&t=${encodeURIComponent(printToken)}&${printOptionsToQuery(options)}`;

    const pdf = await renderPaperPdf(url, {
      landscape: effectivePrintOrientation(options) === "landscape",
      paperSize: options.paperSize,
      margin: options.margin,
    });

    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(safeFileName(paper.title, null)),
        "Content-Length": String(pdf.byteLength),
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    logger.error("paper.share_pdf_failed", error, { paperId: paper.id });
    return Response.json(
      { error: "The PDF could not be generated." },
      { status: 502 },
    );
  }
}
