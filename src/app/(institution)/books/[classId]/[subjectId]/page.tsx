import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, ChevronRight, FileText, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { publishedBookWhere } from "@/lib/books/visibility";
import { db } from "@/lib/db";
import { getT } from "@/i18n/server";
import type { Translate } from "@/i18n/translate";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";

type Params = {
  params: Promise<{ classId: string; subjectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const MAX_QUERY = 100;
const MAX_RESULTS = 40;
const SNIPPET_PAD = 110;

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function snippet(text: string, query: string) {
  const at = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (at < 0) return text.slice(0, SNIPPET_PAD * 2);
  const start = Math.max(0, at - SNIPPET_PAD);
  const end = Math.min(text.length, at + query.length + SNIPPET_PAD);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${
    end < text.length ? "…" : ""
  }`;
}

function pageRange(start: number | null, end: number | null, t: Translate) {
  if (start && end && end !== start) {
    return t("Pages {start}–{end}", { start, end });
  }
  if (start) return t("Page {start}", { start });
  return null;
}

async function loadSubject(classId: string, subjectId: string) {
  return db.classSubject.findFirst({
    where: {
      classId,
      subjectId,
      isActive: true,
      books: { some: publishedBookWhere() },
    },
    select: {
      class: { select: { id: true, name: true, nameBn: true } },
      subject: { select: { id: true, name: true, nameBn: true } },
      books: {
        where: publishedBookWhere(),
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          titleBn: true,
          version: true,
          language: true,
          publishedAt: true,
          chapters: {
            orderBy: { order: "asc" },
            select: {
              id: true,
              title: true,
              titleBn: true,
              pageStart: true,
              pageEnd: true,
              _count: { select: { pages: true } },
            },
          },
        },
      },
    },
  });
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { classId, subjectId } = await params;
  const t = await getT();
  const record = await db.classSubject.findFirst({
    where: { classId, subjectId },
    select: {
      class: { select: { name: true } },
      subject: { select: { name: true } },
    },
  });
  return {
    title: record
      ? t("{class} · {subject} books", {
          class: record.class.name,
          subject: record.subject.name,
        })
      : t("Books"),
  };
}

export default async function InstitutionSubjectBooksPage({
  params,
  searchParams,
}: Params) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.bookView);
  const t = await getT();

  const { classId, subjectId } = await params;
  const query = await searchParams;
  const record = await loadSubject(classId, subjectId);
  if (!record) notFound();

  const books = record.books;
  const requestedBookId = firstValue(query.book);
  const book = books.find((item) => item.id === requestedBookId) ?? books[0];
  const term = firstValue(query.q).trim().slice(0, MAX_QUERY);

  const results = term
    ? await db.bookPage.findMany({
        where: {
          bookChapter: { bookId: book.id },
          plainText: { contains: term, mode: "insensitive" },
        },
        take: MAX_RESULTS,
        orderBy: [
          { bookChapter: { order: "asc" } },
          { order: "asc" },
        ],
        select: {
          id: true,
          pageNumber: true,
          plainText: true,
          bookChapter: { select: { id: true, title: true } },
        },
      })
    : [];

  // The reader numbers pages by position inside the chapter, not by `order`
  // (which keeps gaps when a page is deleted), so map each hit to its position.
  const chapterIds = [...new Set(results.map((result) => result.bookChapter.id))];
  const positionOf = new Map<string, number>();
  if (chapterIds.length > 0) {
    const siblings = await db.bookPage.findMany({
      where: { bookChapterId: { in: chapterIds } },
      orderBy: [{ bookChapterId: "asc" }, { order: "asc" }],
      select: { id: true, bookChapterId: true },
    });
    let scoped = "";
    let position = 0;
    for (const row of siblings) {
      if (row.bookChapterId !== scoped) {
        scoped = row.bookChapterId;
        position = 0;
      }
      position += 1;
      positionOf.set(row.id, position);
    }
  }

  const base = `/books/${classId}/${subjectId}`;

  return (
    <div className="flex flex-col gap-6">
      <nav
        aria-label={t("Breadcrumb")}
        className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground"
      >
        <Link href="/books" className="hover:text-foreground">
          {t("Books")}
        </Link>
        <ChevronRight className="size-3.5" />
        <Link href={`/books/${classId}`} className="hover:text-foreground">
          {record.class.name}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="text-foreground">{record.subject.name}</span>
      </nav>

      <PageHeader
        title={record.subject.name}
        description={book.titleBn || book.title}
      />

      {books.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">{t("Version")}</span>
          {books.map((item) => {
            const active = item.id === book.id;
            const href = `${base}?book=${item.id}${term ? `&q=${encodeURIComponent(term)}` : ""}`;
            return (
              <Link
                key={item.id}
                href={href}
                className={
                  active
                    ? "rounded-full bg-brand px-4 py-1.5 text-sm font-medium text-brand-foreground"
                    : "rounded-full bg-surface px-4 py-1.5 text-sm text-foreground transition-colors hover:bg-surface-alt"
                }
              >
                {item.version}
              </Link>
            );
          })}
        </div>
      ) : null}

      <form method="get" className="flex flex-col gap-3 sm:flex-row">
        <input type="hidden" name="book" value={book.id} />
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            name="q"
            defaultValue={term}
            placeholder={t("Search this book's text")}
            aria-label={t("Search this book's text")}
            className="pl-11"
            maxLength={MAX_QUERY}
          />
        </div>
        <Button type="submit" variant="secondary">
          {t("Search")}
        </Button>
        {term ? (
          <Button asChild variant="ghost">
            <Link href={`${base}?book=${book.id}`}>{t("Clear")}</Link>
          </Button>
        ) : null}
      </form>

      {term ? (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">
              {results.length === 0
                ? t("No matches for “{term}”", { term })
                : results.length === MAX_RESULTS
                  ? t("{count}+ matches for “{term}”", {
                      count: results.length,
                      term,
                    })
                  : t.plural(
                      results.length,
                      {
                        one: "{count} match for “{term}”",
                        other: "{count} matches for “{term}”",
                      },
                      { term },
                    )}
            </h2>
            <Badge variant="muted">{book.version}</Badge>
          </div>

          {results.length > 0 ? (
            <div className="flex flex-col gap-2">
              {results.map((result) => (
                <Link
                  key={result.id}
                  href={`${base}/${book.id}/${result.bookChapter.id}?page=${positionOf.get(result.id) ?? 1}`}
                  className="flex flex-col gap-1 rounded-2xl border border-border bg-white px-4 py-3 transition-colors hover:bg-surface"
                >
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <FileText className="size-3.5" />
                    <span className="truncate">
                      {result.bookChapter.title}
                    </span>
                    {result.pageNumber ? (
                      <span>
                        {t("· page {number}", {
                          number: result.pageNumber,
                        })}
                      </span>
                    ) : null}
                  </div>
                  <p className="line-clamp-3 text-sm leading-relaxed">
                    {snippet(result.plainText, term)}
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Search}
              title={t("Nothing matched")}
              description={t(
                "Try a shorter word or a different spelling.",
              )}
            />
          )}
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">
              {t.plural(book.chapters.length, {
                one: "{count} chapter",
                other: "{count} chapters",
              })}
            </h2>
            <Badge variant="muted">{book.version}</Badge>
          </div>

          {book.chapters.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title={t("No chapters yet")}
              description={t("This book's text is still being prepared.")}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {book.chapters.map((chapter, index) => {
                const range = pageRange(
                  chapter.pageStart,
                  chapter.pageEnd,
                  t,
                );
                return (
                  <Card
                    key={chapter.id}
                    className="flex items-center gap-3 p-4"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-sm font-semibold text-brand-800">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`${base}/${book.id}/${chapter.id}`}
                        className="block truncate font-medium hover:underline"
                      >
                        {chapter.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {chapter.titleBn || range || "—"}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {chapter._count.pages}
                    </span>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
