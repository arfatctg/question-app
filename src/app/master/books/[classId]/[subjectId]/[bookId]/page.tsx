import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Link2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { BookUploadPanel } from "@/components/master/books/upload-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  createBookChapter,
  deleteBook,
  deleteBookChapter,
  linkBookChapter,
  moveBookChapter,
  setBookPublished,
  updateBook,
  updateBookChapter,
} from "@/lib/book-actions";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";
import { bookAiReadiness } from "@/lib/books/readiness";

type Params = {
  params: Promise<{ classId: string; subjectId: string; bookId: string }>;
  searchParams: Promise<{ upload?: string }>;
};

const JOB_LABELS: Record<string, string> = {
  QUEUED: "Queued",
  EXTRACTING: "Extracting",
  REVIEW: "Finished with warnings",
  COMPLETED: "Completed",
  FAILED: "Stopped",
  CANCELLED: "Cancelled",
};

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { bookId } = await params;
  const book = await db.book.findUnique({
    where: { id: bookId },
    select: { title: true, version: true },
  });
  return { title: book ? `${book.title} (${book.version})` : "Book" };
}

export default async function BookPage({ params, searchParams }: Params) {
  await requireMasterAccess(PERMISSIONS.bookView);
  const { classId, subjectId, bookId } = await params;
  const { upload } = await searchParams;

  const [book, readiness] = await Promise.all([
    db.book.findUnique({
      where: { id: bookId },
      select: {
        id: true,
        title: true,
        titleBn: true,
        version: true,
        language: true,
        status: true,
        sourceKey: true,
        pageCount: true,
        sourceSize: true,
        classSubject: {
          select: {
            id: true,
            classId: true,
            subjectId: true,
            class: { select: { name: true } },
            subject: { select: { name: true } },
          },
        },
        chapters: {
          orderBy: { order: "asc" },
          select: {
            id: true,
            title: true,
            titleBn: true,
            pageStart: true,
            pageEnd: true,
            chapterId: true,
            chapter: { select: { title: true } },
            _count: { select: { pages: true } },
          },
        },
        jobs: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            status: true,
            chunksDone: true,
            chunksTotal: true,
            tokensUsed: true,
            createdAt: true,
          },
        },
      },
    }),
    bookAiReadiness(),
  ]);

  if (
    !book ||
    book.classSubject.classId !== classId ||
    book.classSubject.subjectId !== subjectId
  ) {
    notFound();
  }

  const curriculum = await db.chapter.findMany({
    where: { classSubjectId: book.classSubject.id },
    orderBy: { order: "asc" },
    select: { id: true, title: true },
  });

  const pageTotal = book.chapters.reduce(
    (sum, chapter) => sum + chapter._count.pages,
    0,
  );
  const latestJob = book.jobs[0] ?? null;
  const base = `/master/books/${classId}/${subjectId}/${book.id}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href={`/master/books/${classId}/${subjectId}`}
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {book.classSubject.class.name} · {book.classSubject.subject.name}
        </Link>
        <PageHeader
          title={book.title}
          description={`${book.version}${book.titleBn ? ` · ${book.titleBn}` : ""} · ${book.language === "BN" ? "Bangla" : book.language === "EN" ? "English" : "Mixed"}`}
          actions={
            <>
              <Badge variant={book.status === "PUBLISHED" ? "success" : "warning"}>
                {book.status === "PUBLISHED" ? "Published" : "Draft"}
              </Badge>
              <ActionDialog
                trigger={
                  <Button variant="outline" size="sm">
                    <Pencil />
                    Edit
                  </Button>
                }
                title="Edit book details"
                action={updateBook}
              >
                <input type="hidden" name="bookId" value={book.id} />
                <FormGrid>
                  <Field label="Book title">
                    <Input name="title" required defaultValue={book.title} />
                  </Field>
                  <Field label="Bengali title">
                    <Input name="titleBn" defaultValue={book.titleBn ?? ""} />
                  </Field>
                  <Field label="Version">
                    <Input name="version" required defaultValue={book.version} />
                  </Field>
                  <Field label="Language">
                    <select
                      name="language"
                      defaultValue={book.language}
                      className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                    >
                      <option value="BN">Bangla</option>
                      <option value="EN">English</option>
                      <option value="MIXED">Mixed</option>
                    </select>
                  </Field>
                </FormGrid>
              </ActionDialog>
              <ActionForm
                action={setBookPublished}
                values={{
                  bookId: book.id,
                  publish: book.status === "PUBLISHED" ? "false" : "true",
                }}
                variant={book.status === "PUBLISHED" ? "outline" : "brand"}
                confirm={
                  book.status === "PUBLISHED"
                    ? "Unpublish this book? Institutions will no longer see it."
                    : "Publish this book so every institution can read it?"
                }
              >
                {book.status === "PUBLISHED" ? "Unpublish" : "Publish"}
              </ActionForm>
            </>
          }
        />
      </div>

      {upload ? (
        <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
          This version is ready. Upload its PDF below, then run the extraction.
        </p>
      ) : null}

      <BookUploadPanel
        bookId={book.id}
        hasSource={Boolean(book.sourceKey)}
        pageCount={book.pageCount}
        blockCount={pageTotal}
        readiness={
          readiness.ok
            ? {
                ok: true,
                model: readiness.model,
                capability: readiness.capability,
              }
            : { ok: false, error: readiness.error }
        }
      />

      {latestJob ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h2 className="text-lg font-medium">Last extraction</h2>
            <p className="text-sm text-muted-foreground">
              {JOB_LABELS[latestJob.status] ?? latestJob.status} ·{" "}
              {latestJob.chunksDone} of {latestJob.chunksTotal} page ranges ·{" "}
              {latestJob.tokensUsed.toLocaleString()} tokens
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href={`/master/books/extractions/${latestJob.id}`}>
              Open extraction
            </Link>
          </Button>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">Chapters</h2>
            <p className="text-sm text-muted-foreground">
              {book.chapters.length} chapters · {pageTotal} pages
            </p>
          </div>
          <ActionDialog
            trigger={
              <Button size="sm">
                <Plus />
                Add chapter
              </Button>
            }
            title={`Add a chapter to ${book.title}`}
            action={createBookChapter}
            submitLabel="Add chapter"
          >
            <input type="hidden" name="bookId" value={book.id} />
            <FormGrid>
              <Field label="Title">
                <Input name="title" required placeholder="অধ্যায় ১: …" />
              </Field>
              <Field label="Bengali title" hint="Optional if the title already is.">
                <Input name="titleBn" />
              </Field>
              <Field label="First PDF page">
                <Input name="pageStart" type="number" min={1} />
              </Field>
              <Field label="Last PDF page">
                <Input name="pageEnd" type="number" min={1} />
              </Field>
            </FormGrid>
          </ActionDialog>
        </div>

        {book.chapters.length === 0 ? (
          <div className="rounded-2xl bg-surface px-4 py-6 text-center">
            <BookOpen className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-2 text-sm text-muted-foreground">
              No chapters yet. Run the extraction, or add them by hand.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {book.chapters.map((chapter, index) => (
              <li
                key={chapter.id}
                className="flex flex-col gap-3 rounded-2xl bg-surface px-4 py-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`${base}/chapters/${chapter.id}`}
                      className="truncate font-medium hover:underline"
                    >
                      {chapter.title}
                    </Link>
                    <Badge variant="muted">
                      {chapter._count.pages} page{chapter._count.pages === 1 ? "" : "s"}
                    </Badge>
                    {chapter.chapterId ? (
                      <Badge variant="success">
                        <Link2 className="size-3" />
                        {chapter.chapter?.title}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {chapter.pageStart || chapter.pageEnd
                      ? `PDF pages ${chapter.pageStart ?? "?"}–${chapter.pageEnd ?? "?"}`
                      : "No page range"}
                    {chapter.titleBn ? ` · ${chapter.titleBn}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <ActionForm
                    action={moveBookChapter}
                    values={{ bookChapterId: chapter.id, direction: "up" }}
                    variant="ghost"
                    disabled={index === 0}
                  >
                    <ChevronUp />
                    <span className="sr-only">Move up</span>
                  </ActionForm>
                  <ActionForm
                    action={moveBookChapter}
                    values={{ bookChapterId: chapter.id, direction: "down" }}
                    variant="ghost"
                    disabled={index === book.chapters.length - 1}
                  >
                    <ChevronDown />
                    <span className="sr-only">Move down</span>
                  </ActionForm>
                  <ActionDialog
                    trigger={
                      <Button variant="ghost" size="sm">
                        <Pencil />
                        <span className="sr-only">Edit chapter</span>
                      </Button>
                    }
                    title={`Edit “${chapter.title}”`}
                    action={updateBookChapter}
                  >
                    <input type="hidden" name="bookChapterId" value={chapter.id} />
                    <FormGrid>
                      <Field label="Title">
                        <Input name="title" required defaultValue={chapter.title} />
                      </Field>
                      <Field label="Bengali title">
                        <Input name="titleBn" defaultValue={chapter.titleBn ?? ""} />
                      </Field>
                      <Field label="First PDF page">
                        <Input
                          name="pageStart"
                          type="number"
                          min={1}
                          defaultValue={chapter.pageStart ?? ""}
                        />
                      </Field>
                      <Field label="Last PDF page">
                        <Input
                          name="pageEnd"
                          type="number"
                          min={1}
                          defaultValue={chapter.pageEnd ?? ""}
                        />
                      </Field>
                    </FormGrid>
                  </ActionDialog>
                  <ActionDialog
                    trigger={
                      <Button variant="ghost" size="sm">
                        <Link2 />
                        <span className="sr-only">Link curriculum chapter</span>
                      </Button>
                    }
                    title="Link to a curriculum chapter"
                    description="Linking lets questions tagged with that chapter point at this text."
                    action={linkBookChapter}
                    submitLabel="Save link"
                  >
                    <input type="hidden" name="bookChapterId" value={chapter.id} />
                    <Field label="Curriculum chapter">
                      <select
                        name="chapterId"
                        defaultValue={chapter.chapterId ?? ""}
                        className="h-11 w-full rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                      >
                        <option value="">No link</option>
                        {curriculum.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.title}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </ActionDialog>
                  <ActionForm
                    action={deleteBookChapter}
                    values={{ bookChapterId: chapter.id }}
                    confirm={`Delete “${chapter.title}” and its ${chapter._count.pages} page${chapter._count.pages === 1 ? "" : "s"}?`}
                    variant="ghost"
                  >
                    <Trash2 />
                    <span className="sr-only">Delete chapter</span>
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {book.status === "PUBLISHED" ? null : (
        <Card className="flex flex-wrap items-center justify-between gap-3 border border-[#f0d9d9] p-5">
          <div>
            <h2 className="text-lg font-medium">Delete this draft version</h2>
            <p className="text-sm text-muted-foreground">
              Deletes its chapters, pages and the stored PDF. This cannot be undone.
            </p>
          </div>
          <ActionForm
            action={deleteBook}
            values={{ bookId: book.id }}
            confirm={`Delete “${book.title}” (${book.version}) and everything in it?`}
            variant="outline"
          >
            Delete book
          </ActionForm>
        </Card>
      )}
    </div>
  );
}
