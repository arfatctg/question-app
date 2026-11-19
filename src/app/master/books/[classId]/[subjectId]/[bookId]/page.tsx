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
import { getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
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

const JOB_LABELS = {
  QUEUED: "Queued",
  EXTRACTING: "Extracting",
  REVIEW: "Finished with warnings",
  COMPLETED: "Completed",
  FAILED: "Stopped",
  CANCELLED: "Cancelled",
} as const satisfies Record<string, MessageKey>;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const t = await getT();
  const { bookId } = await params;
  const book = await db.book.findUnique({
    where: { id: bookId },
    select: { title: true, version: true },
  });
  return {
    title: book
      ? t("{title} ({version})", { title: book.title, version: book.version })
      : t("Book"),
  };
}

export default async function BookPage({ params, searchParams }: Params) {
  const t = await getT();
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
          description={`${book.version}${book.titleBn ? ` · ${book.titleBn}` : ""} · ${
            book.language === "BN"
              ? t("Bangla")
              : book.language === "EN"
                ? t("English")
                : t("Mixed")
          }`}
          actions={
            <>
              <Badge variant={book.status === "PUBLISHED" ? "success" : "warning"}>
                {book.status === "PUBLISHED" ? t("Published") : t("Draft")}
              </Badge>
              <ActionDialog
                trigger={
                  <Button variant="outline" size="sm">
                    <Pencil />
                    {t("Edit")}
                  </Button>
                }
                title={t("Edit book details")}
                action={updateBook}
              >
                <input type="hidden" name="bookId" value={book.id} />
                <FormGrid>
                  <Field label={t("Book title")}>
                    <Input name="title" required defaultValue={book.title} />
                  </Field>
                  <Field label={t("Bengali title")}>
                    <Input name="titleBn" defaultValue={book.titleBn ?? ""} />
                  </Field>
                  <Field label={t("Version")}>
                    <Input name="version" required defaultValue={book.version} />
                  </Field>
                  <Field label={t("Language")}>
                    <select
                      name="language"
                      defaultValue={book.language}
                      className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                    >
                      <option value="BN">{t("Bangla")}</option>
                      <option value="EN">{t("English")}</option>
                      <option value="MIXED">{t("Mixed")}</option>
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
                    ? t("Unpublish this book? Institutions will no longer see it.")
                    : t("Publish this book so every institution can read it?")
                }
              >
                {book.status === "PUBLISHED" ? t("Unpublish") : t("Publish")}
              </ActionForm>
            </>
          }
        />
      </div>

      {upload ? (
        <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
          {t("This version is ready. Upload its PDF below, then run the extraction.")}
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
            <h2 className="text-lg font-medium">{t("Last extraction")}</h2>
            <p className="text-sm text-muted-foreground">
              {t.text(JOB_LABELS[latestJob.status] ?? latestJob.status)} ·{" "}
              {t("{done} of {total} page ranges · {tokens} tokens", {
                done: latestJob.chunksDone,
                total: latestJob.chunksTotal,
                tokens: latestJob.tokensUsed.toLocaleString(),
              })}
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href={`/master/books/extractions/${latestJob.id}`}>
              {t("Open extraction")}
            </Link>
          </Button>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">{t("Chapters")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("{chapters} chapters · {pages} pages", {
                chapters: book.chapters.length,
                pages: pageTotal,
              })}
            </p>
          </div>
          <ActionDialog
            trigger={
              <Button size="sm">
                <Plus />
                {t("Add chapter")}
              </Button>
            }
            title={t("Add a chapter to {name}", { name: book.title })}
            action={createBookChapter}
            submitLabel={t("Add chapter")}
          >
            <input type="hidden" name="bookId" value={book.id} />
            <FormGrid>
              <Field label={t("Title")}>
                <Input name="title" required placeholder="অধ্যায় ১: …" />
              </Field>
              <Field label={t("Bengali title")} hint={t("Optional if the title already is.")}>
                <Input name="titleBn" />
              </Field>
              <Field label={t("First PDF page")}>
                <Input name="pageStart" type="number" min={1} />
              </Field>
              <Field label={t("Last PDF page")}>
                <Input name="pageEnd" type="number" min={1} />
              </Field>
            </FormGrid>
          </ActionDialog>
        </div>

        {book.chapters.length === 0 ? (
          <div className="rounded-2xl bg-surface px-4 py-6 text-center">
            <BookOpen className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-2 text-sm text-muted-foreground">
              {t("No chapters yet. Run the extraction, or add them by hand.")}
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
                      {t.plural(chapter._count.pages, {
                        one: "{count} page",
                        other: "{count} pages",
                      })}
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
                      ? t("PDF pages {start}–{end}", {
                          start: chapter.pageStart ?? "?",
                          end: chapter.pageEnd ?? "?",
                        })
                      : t("No page range")}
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
                    <span className="sr-only">{t("Move up")}</span>
                  </ActionForm>
                  <ActionForm
                    action={moveBookChapter}
                    values={{ bookChapterId: chapter.id, direction: "down" }}
                    variant="ghost"
                    disabled={index === book.chapters.length - 1}
                  >
                    <ChevronDown />
                    <span className="sr-only">{t("Move down")}</span>
                  </ActionForm>
                  <ActionDialog
                    trigger={
                      <Button variant="ghost" size="sm">
                        <Pencil />
                        <span className="sr-only">{t("Edit chapter")}</span>
                      </Button>
                    }
                    title={t("Edit “{title}”", { title: chapter.title })}
                    action={updateBookChapter}
                  >
                    <input type="hidden" name="bookChapterId" value={chapter.id} />
                    <FormGrid>
                      <Field label={t("Title")}>
                        <Input name="title" required defaultValue={chapter.title} />
                      </Field>
                      <Field label={t("Bengali title")}>
                        <Input name="titleBn" defaultValue={chapter.titleBn ?? ""} />
                      </Field>
                      <Field label={t("First PDF page")}>
                        <Input
                          name="pageStart"
                          type="number"
                          min={1}
                          defaultValue={chapter.pageStart ?? ""}
                        />
                      </Field>
                      <Field label={t("Last PDF page")}>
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
                        <span className="sr-only">{t("Link curriculum chapter")}</span>
                      </Button>
                    }
                    title={t("Link to a curriculum chapter")}
                    description={t("Linking lets questions tagged with that chapter point at this text.")}
                    action={linkBookChapter}
                    submitLabel={t("Save link")}
                  >
                    <input type="hidden" name="bookChapterId" value={chapter.id} />
                    <Field label={t("Curriculum chapter")}>
                      <select
                        name="chapterId"
                        defaultValue={chapter.chapterId ?? ""}
                        className="h-11 w-full rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                      >
                        <option value="">{t("No link")}</option>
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
                    confirm={t.plural(chapter._count.pages, {
                      one: "Delete “{title}” and its {count} page?",
                      other: "Delete “{title}” and its {count} pages?",
                    }, { title: chapter.title })}
                    variant="ghost"
                  >
                    <Trash2 />
                    <span className="sr-only">{t("Delete chapter")}</span>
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
            <h2 className="text-lg font-medium">{t("Delete this draft version")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("Deletes its chapters, pages and the stored PDF. This cannot be undone.")}
            </p>
          </div>
          <ActionForm
            action={deleteBook}
            values={{ bookId: book.id }}
            confirm={t("Delete “{title}” ({version}) and everything in it?", {
              title: book.title,
              version: book.version,
            })}
            variant="outline"
          >
            {t("Delete book")}
          </ActionForm>
        </Card>
      )}
    </div>
  );
}
