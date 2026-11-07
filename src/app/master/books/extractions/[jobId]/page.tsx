import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, RotateCcw, TriangleAlert } from "lucide-react";
import { ActionForm } from "@/components/master/action-form";
import { ExtractionProgress } from "@/components/master/books/extraction-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { BookOutline } from "@/lib/ai/book-extract";
import { retryBookChunk } from "@/lib/book-actions";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

type Params = { params: Promise<{ jobId: string }> };

const CHUNK_BADGES: Record<string, "muted" | "brand" | "success" | "danger" | "warning"> =
  {
    PENDING: "muted",
    RUNNING: "brand",
    SUCCEEDED: "success",
    FAILED: "danger",
    SKIPPED: "warning",
  };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { jobId } = await params;
  const job = await db.bookExtractionJob.findUnique({
    where: { id: jobId },
    select: { book: { select: { title: true } } },
  });
  return { title: job ? `Extracting ${job.book.title}` : "Extraction" };
}

export default async function ExtractionPage({ params }: Params) {
  await requireMasterAccess(PERMISSIONS.bookView);
  const { jobId } = await params;

  const job = await db.bookExtractionJob.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      status: true,
      provider: true,
      model: true,
      totalPages: true,
      frontMatterEnd: true,
      chunksDone: true,
      chunksTotal: true,
      tokensUsed: true,
      tokenBudget: true,
      outline: true,
      warnings: true,
      error: true,
      createdAt: true,
      book: {
        select: {
          id: true,
          title: true,
          version: true,
          classSubject: {
            select: {
              classId: true,
              subjectId: true,
              class: { select: { name: true } },
              subject: { select: { name: true } },
            },
          },
        },
      },
      chunks: {
        orderBy: { index: "asc" },
        select: {
          index: true,
          pageStart: true,
          pageEnd: true,
          status: true,
          attempts: true,
          tokensUsed: true,
          error: true,
        },
      },
    },
  });

  if (!job) notFound();

  const outline = (job.outline ?? null) as BookOutline | null;
  const warningRecord = (job.warnings ?? {}) as { messages?: unknown };
  const warnings = Array.isArray(warningRecord.messages)
    ? warningRecord.messages.filter(
        (message): message is string => typeof message === "string",
      )
    : [];
  const terminal = ["REVIEW", "COMPLETED", "FAILED", "CANCELLED"].includes(
    job.status,
  );

  const base = `/master/books/${job.book.classSubject.classId}/${job.book.classSubject.subjectId}/${job.book.id}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href={base}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {job.book.title} · {job.book.version}
        </Link>
        <PageHeader
          title="Extraction"
          description={`${job.book.classSubject.class.name} · ${job.book.classSubject.subject.name} · ${job.totalPages} pages · ${job.model ?? "no model"}`}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link href={base}>Open the book</Link>
            </Button>
          }
        />
      </div>

      <ExtractionProgress
        jobId={job.id}
        initial={{
          ok: true,
          jobId: job.id,
          status: job.status,
          phase: terminal ? "done" : outline ? "content" : "outline",
          chunksDone: job.chunksDone,
          chunksTotal: job.chunksTotal,
          tokensUsed: job.tokensUsed,
          error: job.error,
          warnings,
        }}
      />

      {outline ? (
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-medium">Chapters found</h2>
            <span className="text-sm text-muted-foreground">
              Text starts at page {outline.contentStartPage} ·{" "}
              {outline.tocPages.length > 0
                ? `contents page ${outline.tocPages.join(", ")}`
                : "no contents page"}
            </span>
          </div>
          {outline.chapters.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No chapters were identified. Check the book and run the extraction again.
            </p>
          ) : (
            <ol className="flex flex-col gap-1.5">
              {outline.chapters.map((chapter) => (
                <li
                  key={chapter.order}
                  className="flex flex-wrap items-center gap-2 rounded-full bg-surface px-4 py-2 text-sm"
                >
                  <span className="font-medium">{chapter.order}.</span>
                  <span>{chapter.title || chapter.label}</span>
                  {chapter.tocPage ? (
                    <span className="text-muted-foreground">
                      contents page {chapter.tocPage}
                    </span>
                  ) : null}
                  {chapter.confidence === "low" ? (
                    <Badge variant="warning">Guessed from headings</Badge>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </Card>
      ) : null}

      {job.chunks.length > 0 ? (
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-lg font-medium">Page ranges</h2>
          <ul className="flex max-h-[28rem] flex-col gap-1.5 overflow-y-auto">
            {job.chunks.map((chunk) => (
              <li
                key={chunk.index}
                className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface px-4 py-2 text-sm"
              >
                <span className="font-medium">
                  Pages {chunk.pageStart}–{chunk.pageEnd}
                </span>
                <Badge variant={CHUNK_BADGES[chunk.status] ?? "muted"}>
                  {chunk.status.toLowerCase()}
                </Badge>
                {chunk.attempts > 0 ? (
                  <span className="text-xs text-muted-foreground">
                    {chunk.attempts} attempt{chunk.attempts === 1 ? "" : "s"}
                  </span>
                ) : null}
                {chunk.tokensUsed ? (
                  <span className="text-xs text-muted-foreground">
                    {chunk.tokensUsed.toLocaleString()} tokens
                  </span>
                ) : null}
                {chunk.error ? (
                  <span className="flex min-w-0 items-center gap-1 text-xs text-[#650707]">
                    <TriangleAlert className="size-3 shrink-0" />
                    <span className="truncate">{chunk.error}</span>
                  </span>
                ) : null}
                {chunk.status === "FAILED" ? (
                  <div className="ml-auto">
                    <ActionForm
                      action={retryBookChunk}
                      values={{ jobId: job.id, index: chunk.index }}
                      variant="outline"
                    >
                      <RotateCcw />
                      Retry
                    </ActionForm>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {warnings.length > 0 ? (
        <Card className="flex flex-col gap-2 border border-[#f0e0c2] p-5">
          <h2 className="text-lg font-medium">What went wrong</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {warnings.map((warning, index) => (
              <li key={`${index}-${warning.slice(0, 24)}`}>{warning}</li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            Tokens used: {job.tokensUsed.toLocaleString()} of{" "}
            {job.tokenBudget.toLocaleString()}
          </p>
        </Card>
      ) : null}
    </div>
  );
}
