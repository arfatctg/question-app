import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, GraduationCap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { publishedBookWhere } from "@/lib/books/visibility";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";

export const metadata: Metadata = { title: "Books" };

export default async function InstitutionBooksPage() {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.bookView);

  const classes = await db.class.findMany({
    where: {
      isActive: true,
      subjects: {
        some: { isActive: true, books: { some: publishedBookWhere() } },
      },
    },
    orderBy: { level: "asc" },
    select: {
      id: true,
      name: true,
      nameBn: true,
      subjects: {
        where: { isActive: true, books: { some: publishedBookWhere() } },
        orderBy: { subject: { name: "asc" } },
        select: {
          subject: { select: { id: true, name: true, nameBn: true } },
          books: { where: publishedBookWhere(), select: { id: true } },
        },
      },
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Books"
        description="Read the published textbook for your class and subject. Every text is searchable, and you can flag anything that looks wrong."
      />

      {classes.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No books published yet"
          description="Textbooks appear here once the platform team publishes them."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {classes.map((classroom) => {
            const subjects = classroom.subjects;
            const bookCount = subjects.reduce(
              (sum, mapping) => sum + mapping.books.length,
              0,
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
                      <p className="text-sm text-muted-foreground">
                        {classroom.nameBn}
                      </p>
                    </div>
                  </div>
                  <Badge variant="brand">{bookCount} books</Badge>
                </div>

                <ul className="flex flex-col gap-2">
                  {subjects.map((mapping) => (
                    <li key={mapping.subject.id}>
                      <Link
                        href={`/books/${classroom.id}/${mapping.subject.id}`}
                        className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-2.5 text-sm transition-colors hover:bg-surface-alt"
                      >
                        <span className="min-w-0 truncate">
                          {mapping.subject.name}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {mapping.books.length} version
                          {mapping.books.length === 1 ? "" : "s"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
