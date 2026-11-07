import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronRight, Flag, List } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field } from "@/components/master/form-fields";
import { sanitizeBookHtml } from "@/lib/books";
import { publishedBookWhere } from "@/lib/books/visibility";
import { createBookReport } from "@/lib/books/report-actions";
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
};

const KIND_STYLES: Record<string, string> = {
  HEADING: "text-xl font-semibold",
  SUBHEADING: "text-base font-semibold",
  NORMAL: "text-[0.95rem] leading-relaxed",
  LIST_ITEM: "text-[0.95rem] leading-relaxed pl-5 relative before:absolute before:left-1 before:content-['•']",
};

const REASONS = [
  { value: "WRONG_CONTENT", label: "The text is wrong" },
  { value: "MISSPELLING", label: "Misspelling or broken word" },
  { value: "MISSING_CONTENT", label: "Something is missing" },
  { value: "OTHER", label: "Something else" },
] as const;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { chapterId } = await params;
  const chapter = await db.bookChapter.findUnique({
    where: { id: chapterId },
    select: { title: true },
  });
  return { title: chapter?.title ?? "Books" };
}

export default async function BookChapterReaderPage({ params }: Params) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.bookView);

  const { classId, subjectId, bookId, chapterId } = await params;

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

  const contents = await db.bookContent.findMany({
    where: { bookChapterId: chapter.id },
    orderBy: { order: "asc" },
    select: { id: true, kind: true, html: true, pageNumber: true },
  });

  const previous = index > 0 ? book.chapters[index - 1] : null;
  const next =
    index < book.chapters.length - 1 ? book.chapters[index + 1] : null;
  const base = `/books/${classId}/${subjectId}/${book.id}`;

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
        <Link
          href={`/books/${classId}/${subjectId}`}
          className="hover:text-foreground"
        >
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
          {chapter.pageStart ? (
            <Badge variant="muted">
              {chapter.pageEnd && chapter.pageEnd !== chapter.pageStart
                ? `Pages ${chapter.pageStart}–${chapter.pageEnd}`
                : `Page ${chapter.pageStart}`}
            </Badge>
          ) : null}
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {chapter.title}
        </h1>
      </div>

      <Card className="p-5 sm:p-7">
        {contents.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This chapter has no text yet.
          </p>
        ) : (
          <article className="mx-auto flex max-w-3xl flex-col gap-1.5">
            {contents.map((block) => (
              <div
                key={block.id}
                id={`content-${block.id}`}
                className="group relative flex items-start gap-2 rounded-xl px-2 py-1"
              >
                <div
                  className={`rich-text min-w-0 flex-1 text-foreground ${
                    KIND_STYLES[block.kind] ?? KIND_STYLES.NORMAL
                  }`}
                  dangerouslySetInnerHTML={{
                    __html: sanitizeBookHtml(block.html),
                  }}
                />
                <ActionDialog
                  title="Report this text"
                  description="The platform team is taken straight to this exact block. Please tell them what is wrong."
                  action={createBookReport}
                  submitLabel="Send report"
                  trigger={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <Flag className="size-4" />
                      <span className="sr-only">Report this text</span>
                    </Button>
                  }
                >
                  <input type="hidden" name="contentId" value={block.id} />
                  <Field label="What is wrong?" htmlFor={`reason-${block.id}`}>
                    <select
                      id={`reason-${block.id}`}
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
                    htmlFor={`note-${block.id}`}
                    hint="Up to 1000 characters. The exact wording you expected helps a lot."
                  >
                    <Textarea
                      id={`note-${block.id}`}
                      name="note"
                      rows={3}
                      maxLength={1000}
                      placeholder="What did you expect to see?"
                    />
                  </Field>
                </ActionDialog>
              </div>
            ))}
          </article>
        )}
      </Card>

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
