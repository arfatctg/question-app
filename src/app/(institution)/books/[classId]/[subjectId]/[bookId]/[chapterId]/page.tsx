import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Flag, List } from "lucide-react";
import { PageTurner } from "@/components/books/page-turner";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Textarea } from "@/components/ui/textarea";
import { sanitizeBookHtml } from "@/lib/books";
import { createBookReport } from "@/lib/books/report-actions";
import { publishedBookWhere } from "@/lib/books/visibility";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";

type Params = {
  params: Promise<{
    classId: string;
    subjectId: string;
    bookId: string;
    chapterId: string;
  }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const REASONS = [
  { value: "WRONG_CONTENT", label: "The text is wrong" },
  { value: "MISSPELLING", label: "Misspelling or broken word" },
  { value: "MISSING_CONTENT", label: "Something is missing" },
  { value: "OTHER", label: "Something else" },
] as const;

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { chapterId } = await params;
  const chapter = await db.bookChapter.findUnique({
    where: { id: chapterId },
    select: { title: true },
  });
  return { title: chapter?.title ?? "Books" };
}

export default async function BookChapterReaderPage({ params, searchParams }: Params) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.bookView);

  const { classId, subjectId, bookId, chapterId } = await params;
  const query = await searchParams;

  const book = await db.book.findFirst({
    where: {
      id: bookId,
      classSubject: { classId, subjectId },
      ...publishedBookWhere(),
    },
    select: {
      id: true,
      title: true,
      version: true,
      classSubject: {
        select: {
          class: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true } },
        },
      },
      chapters: {
        orderBy: { order: "asc" },
        select: { id: true, title: true, pageStart: true, pageEnd: true },
      },
    },
  });
  if (!book) notFound();

  const index = book.chapters.findIndex((item) => item.id === chapterId);
  if (index < 0) notFound();
  const chapter = book.chapters[index];

  const pages = await db.bookPage.findMany({
    where: { bookChapterId: chapter.id },
    orderBy: { order: "asc" },
    select: { id: true, pageNumber: true },
  });

  const requested = Number.parseInt(firstValue(query.page), 10);
  const position = Math.min(
    Math.max(Number.isFinite(requested) ? requested : 1, 1),
    Math.max(pages.length, 1),
  );
  const current = pages[position - 1] ?? null;
  const page = current
    ? await db.bookPage.findUnique({
        where: { id: current.id },
        select: { id: true, html: true, pageNumber: true },
      })
    : null;

  const previous = index > 0 ? book.chapters[index - 1] : null;
  const next = index < book.chapters.length - 1 ? book.chapters[index + 1] : null;
  const base = `/books/${classId}/${subjectId}/${book.id}`;
  const chapterHref = `${base}/${chapter.id}`;
  const pageHref = (number: number) => `${chapterHref}?page=${number}`;

  return (
    <div className="flex flex-col gap-5">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground"
      >
        <Link href="/books" className="hover:text-foreground">
          Books
        </Link>
        <ChevronRight className="size-3.5" />
        <Link href={`/books/${classId}`} className="hover:text-foreground">
          {book.classSubject.class.name}
        </Link>
        <ChevronRight className="size-3.5" />
        <Link href={`/books/${classId}/${subjectId}`} className="hover:text-foreground">
          {book.classSubject.subject.name}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="max-w-40 truncate">{book.version}</span>
      </nav>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand">
            Chapter {index + 1} of {book.chapters.length}
          </Badge>
          {pages.length > 0 ? (
            <Badge variant="muted">
              {pages.length} page{pages.length === 1 ? "" : "s"}
            </Badge>
          ) : null}
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{chapter.title}</h1>
      </div>

      {!page ? (
        <EmptyState
          icon={BookOpen}
          title="This chapter has no pages yet"
          description="Its text is still being prepared."
        />
      ) : (
        <>
          <article
            id={`page-${page.id}`}
            aria-label={`Page ${position} of ${pages.length}`}
            className="mx-auto w-full max-w-3xl scroll-mt-24 rounded-3xl border border-border bg-white px-6 py-10 shadow-soft sm:px-14 sm:py-16"
          >
            <div
              className="book-page"
              dangerouslySetInnerHTML={{ __html: sanitizeBookHtml(page.html) }}
            />
            <div className="mt-10 flex items-center justify-between gap-3 border-t border-border pt-4">
              <span className="text-xs text-muted-foreground">
                {page.pageNumber
                  ? `Printed page ${page.pageNumber}`
                  : `${chapter.title}`}
              </span>
              <ActionDialog
                title="Report this page"
                description="The platform team is taken straight to this exact page. Please tell them what is wrong."
                action={createBookReport}
                submitLabel="Send report"
                trigger={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Flag className="size-4" />
                    Report this page
                  </Button>
                }
              >
                <input type="hidden" name="pageId" value={page.id} />
                <Field label="What is wrong?" htmlFor="report-reason">
                  <select
                    id="report-reason"
                    name="reason"
                    defaultValue="WRONG_CONTENT"
                    className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
                  >
                    {REASONS.map((reason) => (
                      <option key={reason.value} value={reason.value}>
                        {reason.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Note (optional)"
                  htmlFor="report-note"
                  hint="Up to 1000 characters. The exact wording you expected helps a lot."
                >
                  <Textarea
                    id="report-note"
                    name="note"
                    rows={3}
                    maxLength={1000}
                    placeholder="What did you expect to see?"
                  />
                </Field>
              </ActionDialog>
            </div>
          </article>

          <PageTurner
            prevHref={position > 1 ? pageHref(position - 1) : null}
            nextHref={position < pages.length ? pageHref(position + 1) : null}
            current={position}
            total={pages.length}
            action={chapterHref}
          />
        </>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/books/${classId}/${subjectId}?book=${book.id}`}>
            <List /> All chapters
          </Link>
        </Button>

        <div className="flex items-center gap-2">
          {previous ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`${base}/${previous.id}`}>
                <ArrowLeft /> {previous.title}
              </Link>
            </Button>
          ) : null}
          {next ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`${base}/${next.id}`}>
                {next.title} <ArrowRight />
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
