import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { publishedBookWhere } from "@/lib/books/visibility";
import { db } from "@/lib/db";
import { getT } from "@/i18n/server";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";

type Params = { params: Promise<{ classId: string }> };

async function loadClass(classId: string) {
  return db.class.findFirst({
    where: { id: classId, isActive: true },
    select: {
      id: true,
      name: true,
      nameBn: true,
      subjects: {
        where: { isActive: true, books: { some: publishedBookWhere() } },
        orderBy: { subject: { name: "asc" } },
        select: {
          subject: { select: { id: true, name: true, nameBn: true } },
          books: {
            where: publishedBookWhere(),
            orderBy: { order: "asc" },
            select: { id: true, title: true, version: true, language: true },
          },
        },
      },
    },
  });
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { classId } = await params;
  const t = await getT();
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

export default async function InstitutionClassBooksPage({ params }: Params) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.bookView);
  const t = await getT();

  const { classId } = await params;
  const classroom = await loadClass(classId);
  if (!classroom) notFound();

  return (
    <div className="flex flex-col gap-6">
      <nav
        aria-label={t("Breadcrumb")}
        className="flex items-center gap-1 text-sm text-muted-foreground"
      >
        <Link href="/books" className="hover:text-foreground">
          {t("Books")}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="text-foreground">{classroom.name}</span>
      </nav>

      <PageHeader
        title={classroom.name}
        description={
          classroom.nameBn
            ? t("{name} · choose a subject to read its textbook.", {
                name: classroom.nameBn,
              })
            : t("Choose a subject to read its textbook.")
        }
      />

      {classroom.subjects.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={t("No books for this class yet")}
          description={t(
            "Textbooks appear here once the platform team publishes them.",
          )}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {classroom.subjects.map((mapping) => (
            <Card key={mapping.subject.id} className="flex flex-col gap-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">
                    {mapping.subject.name}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {mapping.subject.nameBn}
                  </p>
                </div>
                <Badge variant="brand">{mapping.books.length}</Badge>
              </div>

              <ul className="flex flex-col gap-2">
                {mapping.books.map((book) => (
                  <li key={book.id}>
                    <Link
                      href={`/books/${classroom.id}/${mapping.subject.id}?book=${book.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-2.5 text-sm transition-colors hover:bg-surface-alt"
                    >
                      <span className="min-w-0 truncate">{book.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {book.version}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
