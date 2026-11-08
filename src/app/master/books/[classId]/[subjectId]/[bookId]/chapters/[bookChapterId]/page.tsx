import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { PageEditor } from "@/components/master/books/page-editor";
import { PageImportPanel } from "@/components/master/books/page-import-panel";
import type { ProgressState } from "@/components/master/books/extraction-progress";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  deleteBookPage,
  moveBookPage,
  moveBookPageToChapter,
  saveBookPage,
} from "@/lib/book-actions";
import { sanitizeBookHtml } from "@/lib/books";
import { bookAiReadiness } from "@/lib/books/readiness";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

type Params = {
  params: Promise<{
    classId: string;
    subjectId: string;
    bookId: string;
    bookChapterId: string;
  }>;
};

const TERMINAL = ["REVIEW", "COMPLETED", "FAILED", "CANCELLED"];

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { bookChapterId } = await params;
  const chapter = await db.bookChapter.findUnique({
    where: { id: bookChapterId },
    select: { title: true },
  });
  return { title: chapter ? chapter.title : "Book contents" };
}

export default async function BookChapterPage({ params }: Params) {
  await requireMasterAccess(PERMISSIONS.bookView);
  const { classId, subjectId, bookId, bookChapterId } = await params;

  const chapter = await db.bookChapter.findUnique({
    where: { id: bookChapterId },
    select: {
      id: true,
      title: true,
      titleBn: true,
      pageStart: true,
      pageEnd: true,
      book: {
        select: {
          id: true,
          title: true,
          version: true,
          status: true,
          language: true,
          sourceKey: true,
          pageCount: true,
          classSubject: {
            select: {
              classId: true,
              subjectId: true,
              class: { select: { name: true } },
              subject: { select: { name: true } },
            },
          },
          chapters: {
            orderBy: { order: "asc" },
            select: { id: true, title: true },
          },
        },
      },
      pages: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          order: true,
          pageNumber: true,
          pdfPage: true,
          html: true,
          source: true,
        },
      },
    },
  });

  if (
    !chapter ||
    chapter.book.id !== bookId ||
    chapter.book.classSubject.classId !== classId ||
    chapter.book.classSubject.subjectId !== subjectId
  ) {
    notFound();
  }

  const [bookPageCount, job, readiness] = await Promise.all([
    db.bookPage.count({ where: { bookChapter: { bookId } } }),
    db.bookExtractionJob.findFirst({
      where: { bookChapterId: chapter.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        chunksDone: true,
        chunksTotal: true,
        tokensUsed: true,
        warnings: true,
        error: true,
      },
    }),
    bookAiReadiness(),
  ]);

  const base = `/master/books/${classId}/${subjectId}/${bookId}`;
  const targetChapters = chapter.book.chapters.filter(
    (item) => item.id !== chapter.id,
  );
  const lastNumbered = [...chapter.pages]
    .reverse()
    .find((page) => page.pageNumber !== null);
  const nextPageNumber =
    lastNumbered?.pageNumber != null
      ? lastNumbered.pageNumber + 1
      : (chapter.pageStart ?? null);

  const warningRecord = (job?.warnings ?? {}) as { messages?: unknown };
  const warnings = Array.isArray(warningRecord.messages)
    ? warningRecord.messages.filter(
        (message): message is string => typeof message === "string",
      )
    : [];
  const runningJob: ProgressState | null =
    job && job.status !== "COMPLETED" && job.status !== "CANCELLED"
      ? {
          ok: true,
          jobId: job.id,
          status: job.status,
          phase: TERMINAL.includes(job.status) ? "done" : "content",
          chunksDone: job.chunksDone,
          chunksTotal: job.chunksTotal,
          tokensUsed: job.tokensUsed,
          error: job.error,
          warnings,
        }
      : null;

  const voiceLanguage =
    chapter.book.language === "EN"
      ? "EN"
      : chapter.book.language === "MIXED"
        ? "MIXED"
        : "BN";

  const editorFields = (page?: (typeof chapter.pages)[number]) => (
    <>
      {page ? <input type="hidden" name="pageId" value={page.id} /> : null}
      <input type="hidden" name="bookChapterId" value={chapter.id} />
      <Field
        label="Printed page number"
        hint="The number printed on the page, if it has one. This is what the reader shows."
      >
        <Input
          name="pageNumber"
          type="number"
          min={1}
          defaultValue={page?.pageNumber ?? nextPageNumber ?? ""}
        />
      </Field>
      <Field label="Page content">
        <PageEditor
          chapterId={chapter.id}
          defaultValue={page?.html ?? ""}
          voiceLanguage={voiceLanguage}
        />
      </Field>
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href={base}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {chapter.book.title} · {chapter.book.version}
        </Link>
        <PageHeader
          title={chapter.title}
          description={`${chapter.book.classSubject.class.name} · ${chapter.book.classSubject.subject.name}${chapter.titleBn ? ` · ${chapter.titleBn}` : ""}`}
          actions={
            <ActionDialog
              trigger={
                <Button size="sm">
                  <Plus />
                  Add page
                </Button>
              }
              title={`Add a page to “${chapter.title}”`}
              description="Write the page by hand. It is added at the end of the chapter."
              action={saveBookPage}
              submitLabel="Add page"
              wide
            >
              {editorFields()}
            </ActionDialog>
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant={chapter.book.status === "PUBLISHED" ? "success" : "warning"}>
          {chapter.book.status === "PUBLISHED" ? "Published" : "Draft"}
        </Badge>
        <span>
          {chapter.pages.length} page{chapter.pages.length === 1 ? "" : "s"}
        </span>
        {chapter.pageStart || chapter.pageEnd ? (
          <span>
            · PDF pages {chapter.pageStart ?? "?"}–{chapter.pageEnd ?? "?"}
          </span>
        ) : null}
      </div>

      <PageImportPanel
        chapterId={chapter.id}
        chapterTitle={chapter.title}
        chapterPageCount={chapter.pages.length}
        defaultFirstPage={chapter.pageStart}
        book={{
          id: chapter.book.id,
          hasSource: chapter.book.sourceKey !== null,
          pageCount: chapter.book.pageCount,
          pageTotal: bookPageCount,
        }}
        readiness={readiness}
        runningJob={runningJob}
      />

      {chapter.pages.length === 0 ? (
        <EmptyState
          icon={Pencil}
          title="No pages in this chapter yet"
          description="Import the chapter’s page images or its PDF above, or write the first page by hand."
        />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-medium">Pages</h2>
            <p className="text-sm text-muted-foreground">
              The reader shows these in this order.
            </p>
          </div>

          <ul className="flex flex-col gap-3">
            {chapter.pages.map((page, index) => {
              const body = sanitizeBookHtml(page.html);
              return (
                <li
                  key={page.id}
                  id={`page-${page.id}`}
                  className="scroll-mt-24 rounded-3xl border border-border bg-white p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="muted">Page {index + 1}</Badge>
                    {page.pageNumber ? (
                      <span className="text-xs text-muted-foreground">
                        printed page {page.pageNumber}
                      </span>
                    ) : null}
                    {page.pdfPage ? (
                      <span className="text-xs text-muted-foreground">
                        · PDF page {page.pdfPage}
                      </span>
                    ) : null}
                    {page.source === "MANUAL" ? (
                      <Badge variant="outline">Written by hand</Badge>
                    ) : null}

                    <div className="ml-auto flex items-center gap-1">
                      <ActionForm
                        action={moveBookPage}
                        values={{ pageId: page.id, direction: "up" }}
                        variant="ghost"
                        disabled={index === 0}
                      >
                        <ChevronUp />
                        <span className="sr-only">Move page up</span>
                      </ActionForm>
                      <ActionForm
                        action={moveBookPage}
                        values={{ pageId: page.id, direction: "down" }}
                        variant="ghost"
                        disabled={index === chapter.pages.length - 1}
                      >
                        <ChevronDown />
                        <span className="sr-only">Move page down</span>
                      </ActionForm>
                      <ActionDialog
                        trigger={
                          <Button variant="ghost" size="sm">
                            <Pencil />
                            <span className="sr-only">Edit page</span>
                          </Button>
                        }
                        title={`Edit page ${index + 1}`}
                        action={saveBookPage}
                        submitLabel="Save page"
                        wide
                      >
                        {editorFields(page)}
                      </ActionDialog>
                      {targetChapters.length > 0 ? (
                        <ActionDialog
                          trigger={
                            <Button variant="ghost" size="sm">
                              <ArrowRightLeft />
                              <span className="sr-only">Move to another chapter</span>
                            </Button>
                          }
                          title={`Move page ${index + 1} to another chapter`}
                          action={moveBookPageToChapter}
                          submitLabel="Move page"
                        >
                          <input type="hidden" name="pageId" value={page.id} />
                          <Field
                            label="Chapter"
                            hint="The page is added at the end of that chapter."
                          >
                            <select
                              name="targetChapterId"
                              defaultValue=""
                              className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                            >
                              <option value="" disabled>
                                Choose a chapter
                              </option>
                              {targetChapters.map((target) => (
                                <option key={target.id} value={target.id}>
                                  {target.title}
                                </option>
                              ))}
                            </select>
                          </Field>
                        </ActionDialog>
                      ) : null}
                      <ActionForm
                        action={deleteBookPage}
                        values={{ pageId: page.id }}
                        confirm={`Delete page ${index + 1}? Its pictures are deleted too.`}
                        variant="ghost"
                      >
                        <Trash2 />
                        <span className="sr-only">Delete page</span>
                      </ActionForm>
                    </div>
                  </div>

                  {body ? (
                    <div
                      className="book-page mt-4 rounded-2xl bg-surface/60 px-6 py-5"
                      dangerouslySetInnerHTML={{ __html: body }}
                    />
                  ) : (
                    <p className="mt-4 text-sm text-muted-foreground">
                      This page has no text yet. Use Edit to write it.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {targetChapters.length === 0 ? (
        <Card className="p-5 text-sm text-muted-foreground">
          This is the only chapter in the book, so a page cannot be moved elsewhere yet.
        </Card>
      ) : null}
    </div>
  );
}
