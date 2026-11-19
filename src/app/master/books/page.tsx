import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Flag, GraduationCap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Books") };
}

export default async function BooksOverviewPage() {
  const t = await getT();
  await requireMasterAccess(PERMISSIONS.bookView);

  const [classes, openReports] = await Promise.all([
    db.class.findMany({
      orderBy: { level: "asc" },
      select: {
        id: true,
        name: true,
        nameBn: true,
        isActive: true,
        subjects: {
          orderBy: { subject: { name: "asc" } },
          select: {
            id: true,
            subject: { select: { id: true, name: true, nameBn: true } },
            books: { select: { id: true, status: true } },
          },
        },
      },
    }),
    db.bookPageReport.count({ where: { status: "OPEN" } }),
  ]);

  const totalBooks = classes.reduce(
    (sum, item) =>
      sum + item.subjects.reduce((inner, mapping) => inner + mapping.books.length, 0),
    0,
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("Books")}
        description={t("Upload a textbook PDF for a class and subject. The AI reads its table of contents, builds the chapters, and extracts every page into readable text you review before publishing.")}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/master/books/reports">
                <Flag />
                {t("Reports")}
                {openReports > 0 ? (
                  <Badge variant="warning">{openReports}</Badge>
                ) : null}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/master/taxonomy">{t("Manage classes")}</Link>
            </Button>
          </>
        }
      />

      {totalBooks === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={t("No textbooks yet")}
          description={t("Pick a class below, then a subject, and upload the PDF to start extracting its chapters.")}
          action={
            <Button asChild variant="brand">
              <Link href={classes[0] ? `/master/books/${classes[0].id}` : "/master/taxonomy"}>
                {t("Choose a class")}
              </Link>
            </Button>
          }
        />
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {classes.map((classroom) => {
          const books = classroom.subjects.flatMap((mapping) => mapping.books);
          const published = books.filter((book) => book.status === "PUBLISHED").length;
          const withBooks = classroom.subjects.filter(
            (mapping) => mapping.books.length > 0,
          );

          return (
            <Card key={classroom.id} className="flex flex-col gap-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-100 text-brand-800">
                    <GraduationCap className="size-5" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold leading-tight">
                      {classroom.name}
                    </h2>
                    <p className="text-sm text-muted-foreground">{classroom.nameBn}</p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  {classroom.isActive ? null : <Badge variant="muted">{t("Disabled")}</Badge>}
                  <Badge variant={books.length > 0 ? "brand" : "muted"}>
                    {t.plural(books.length, {
                      one: "{count} book",
                      other: "{count} books",
                    })}
                  </Badge>
                </div>
              </div>

              {withBooks.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {withBooks.map((mapping) => {
                    const subjectPublished = mapping.books.filter(
                      (book) => book.status === "PUBLISHED",
                    ).length;
                    return (
                      <li key={mapping.id}>
                        <Link
                          href={`/master/books/${classroom.id}/${mapping.subject.id}`}
                          className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-2.5 text-sm transition-colors hover:bg-surface-alt"
                        >
                          <span className="min-w-0 truncate">{mapping.subject.name}</span>
                          <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                            {mapping.books.length}
                            {subjectPublished > 0 ? (
                              <Badge variant="success">{t("{count} live", { count: subjectPublished })}</Badge>
                            ) : (
                              <Badge variant="muted">{t("draft")}</Badge>
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("No textbooks for this class yet. Open a subject to upload one.")}
                </p>
              )}

              <div className="mt-auto flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">
                  {published > 0
                    ? t("{count} published", { count: published })
                    : t("{count} subjects mapped", { count: classroom.subjects.length })}
                </span>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/master/books/${classroom.id}`}>{t("Open class")}</Link>
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
