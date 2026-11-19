import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BookOpen, GraduationCap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

type Params = { params: Promise<{ classId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const t = await getT();
  const { classId } = await params;
  const classroom = await db.class.findUnique({
    where: { id: classId },
    select: { name: true },
  });
  return {
    title: classroom
      ? t("{name} books", { name: classroom.name })
      : t("Books"),
  };
}

export default async function ClassBooksPage({ params }: Params) {
  const t = await getT();
  await requireMasterAccess(PERMISSIONS.bookView);
  const { classId } = await params;

  const classroom = await db.class.findUnique({
    where: { id: classId },
    select: {
      id: true,
      name: true,
      nameBn: true,
      isActive: true,
      subjects: {
        orderBy: { subject: { name: "asc" } },
        select: {
          id: true,
          isActive: true,
          subject: {
            select: { id: true, name: true, nameBn: true, code: true, isActive: true },
          },
          books: { select: { id: true, status: true } },
        },
      },
    },
  });
  if (!classroom) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/master/books"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t("All classes")}
        </Link>
        <PageHeader
          title={classroom.name}
          description={t("{name} — choose a subject to see its textbook versions.", {
            name: classroom.nameBn ?? "",
          })}
          actions={
            <Badge variant={classroom.isActive ? "success" : "muted"}>
              {classroom.isActive ? t("Active") : t("Disabled")}
            </Badge>
          }
        />
      </div>

      {classroom.subjects.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title={t("No subjects mapped to this class")}
          description={t("Map a subject to this class in Taxonomy, then come back to upload its textbook.")}
          action={
            <Button asChild variant="brand">
              <Link href="/master/taxonomy">{t("Open Taxonomy")}</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {classroom.subjects.map((mapping) => {
            const published = mapping.books.filter(
              (book) => book.status === "PUBLISHED",
            ).length;
            const drafts = mapping.books.length - published;

            return (
              <Card key={mapping.id} className="flex flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold">{mapping.subject.name}</h2>
                    <p className="text-sm text-muted-foreground">
                      {mapping.subject.nameBn} · {mapping.subject.code}
                    </p>
                  </div>
                  <BookOpen className="size-5 shrink-0 text-muted-foreground" />
                </div>

                <div className="flex flex-wrap gap-2">
                  {mapping.books.length === 0 ? (
                    <Badge variant="muted">{t("No book yet")}</Badge>
                  ) : (
                    <>
                      {published > 0 ? (
                        <Badge variant="success">{t("{count} published", { count: published })}</Badge>
                      ) : null}
                      {drafts > 0 ? <Badge variant="warning">{t("{count} draft", { count: drafts })}</Badge> : null}
                    </>
                  )}
                  {mapping.isActive ? null : <Badge variant="muted">{t("Subject disabled")}</Badge>}
                  {mapping.subject.isActive ? null : (
                    <Badge variant="muted">{t("Subject off")}</Badge>
                  )}
                </div>

                <Button asChild variant="outline" size="sm" className="mt-auto w-fit">
                  <Link href={`/master/books/${classroom.id}/${mapping.subject.id}`}>
                    {mapping.books.length === 0 ? t("Upload PDF") : t("Open subject")}
                  </Link>
                </Button>
              </Card>
            );
          })}
        </div>
      )}

      {classroom.subjects.length > 0 &&
      classroom.subjects.every((mapping) => mapping.books.length === 0) ? (
        <p className="text-sm text-muted-foreground">
          {t("A subject needs a mapping to this class before a book can be added. Missing a subject? Add it under")}{" "}
          <Link href="/master/taxonomy" className="underline underline-offset-4">
            {t("Taxonomy")}
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
