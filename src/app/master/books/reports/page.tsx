import type { Metadata } from "next";
import type { BookReportStatus } from "@prisma/client";
import Link from "next/link";
import { ArrowLeft, Check, Flag, X } from "lucide-react";
import { ActionForm } from "@/components/master/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import { resolveBookReport } from "@/lib/book-actions";
import { readReportSnapshot } from "@/lib/books";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Textbook reports") };
}

type Search = { searchParams: Promise<{ status?: string }> };

const FILTERS = [
  { value: "OPEN", label: "Open" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "DISMISSED", label: "Dismissed" },
  { value: "ALL", label: "All" },
] as const satisfies ReadonlyArray<{ value: string; label: MessageKey }>;

const REASONS = {
  WRONG_CONTENT: "Wrong content",
  MISSPELLING: "Spelling mistake",
  MISSING_CONTENT: "Missing text",
  OTHER: "Something else",
} as const satisfies Record<string, MessageKey>;

const STATUS_BADGES: Record<string, "warning" | "success" | "muted"> = {
  OPEN: "warning",
  RESOLVED: "success",
  DISMISSED: "muted",
};

const STATUS_LABELS = {
  OPEN: "open",
  RESOLVED: "resolved",
  DISMISSED: "dismissed",
} as const satisfies Record<string, MessageKey>;

export default async function BookReportsPage({ searchParams }: Search) {
  const t = await getT();
  const locale = await getLocale();
  await requireMasterAccess(PERMISSIONS.bookView);
  const { status: requested } = await searchParams;
  const status = FILTERS.some((filter) => filter.value === requested)
    ? (requested as string)
    : "OPEN";

  const [reports, counts] = await Promise.all([
    db.bookPageReport.findMany({
      where: status === "ALL" ? {} : { status: status as BookReportStatus },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        reason: true,
        note: true,
        status: true,
        snapshot: true,
        createdAt: true,
        resolvedAt: true,
        institution: { select: { name: true } },
        reporter: { select: { name: true } },
        resolvedBy: { select: { name: true } },
        page: {
          select: {
            id: true,
            pageNumber: true,
            plainText: true,
            bookChapter: {
              select: {
                title: true,
                book: {
                  select: {
                    title: true,
                    version: true,
                    classSubject: {
                      select: {
                        class: { select: { name: true } },
                        subject: { select: { name: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    db.bookPageReport.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);

  const countOf = (value: string) =>
    value === "ALL"
      ? counts.reduce((sum, row) => sum + row._count._all, 0)
      : (counts.find((row) => row.status === value)?._count._all ?? 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/master/books"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t("Books")}
        </Link>
        <PageHeader
          title={t("Textbook reports")}
          description={t("Institutions flag wrong or misspelled pages. Open a report to land on the exact page it came from.")}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((filter) => {
          const active = filter.value === status;
          const count = countOf(filter.value);
          return (
            <Link
              key={filter.value}
              href={`/master/books/reports?status=${filter.value}`}
              className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm transition-colors ${
                active
                  ? "border-brand bg-brand text-brand-foreground"
                  : "border-border bg-surface text-foreground hover:bg-surface-alt"
              }`}
            >
              {t(filter.label)}
              <span className={active ? "opacity-80" : "text-muted-foreground"}>
                {count}
              </span>
            </Link>
          );
        })}
      </div>

      {reports.length === 0 ? (
        <EmptyState
          icon={Flag}
          title={status === "OPEN" ? t("No open reports") : t("Nothing here")}
          description={
            status === "OPEN"
              ? t("When an institution flags a mistake in a textbook, it appears here with a link to the exact page.")
              : t("No reports have this status.")
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {reports.map((report) => {
            const snapshot = readReportSnapshot(report.snapshot);
            const live = report.page.bookChapter.book;
            const breadcrumb = snapshot
              ? `${snapshot.className} · ${snapshot.subjectName} · ${snapshot.bookTitle} (${snapshot.version}) · ${snapshot.chapterTitle}`
              : `${live.classSubject.class.name} · ${live.classSubject.subject.name} · ${live.title} (${live.version}) · ${report.page.bookChapter.title}`;
            const pageNumber = report.page.pageNumber ?? snapshot?.pageNumber ?? null;
            const excerpt = snapshot?.excerpt || report.page.plainText.slice(0, 400);

            return (
              <li key={report.id}>
                <Card className="flex flex-col gap-3 p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={STATUS_BADGES[report.status] ?? "muted"}>
                      {t(STATUS_LABELS[report.status] ?? "open")}
                    </Badge>
                    <Badge variant="outline">
                      {t(REASONS[report.reason as keyof typeof REASONS] ?? "Something else")}
                    </Badge>
                    <span className="text-sm text-muted-foreground">
                      {report.institution.name}
                      {report.reporter ? ` · ${report.reporter.name}` : ""} ·{" "}
                      {formatDateTime(locale, report.createdAt)}
                    </span>
                  </div>

                  <div>
                    <p className="text-sm text-muted-foreground">{breadcrumb}</p>
                    <blockquote className="mt-2 border-l-2 border-brand pl-3 text-sm text-foreground">
                      {excerpt}
                      {pageNumber ? (
                        <span className="ml-2 whitespace-nowrap text-xs text-muted-foreground">
                          {t("page {number}", { number: pageNumber })}
                        </span>
                      ) : null}
                    </blockquote>
                  </div>

                  {report.note ? (
                    <p className="rounded-2xl bg-surface px-4 py-3 text-sm">
                      {report.note}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/master/books/pages/${report.page.id}`}>
                        {t("Open the page")}
                      </Link>
                    </Button>
                    {report.status === "OPEN" ? (
                      <>
                        <ActionForm
                          action={resolveBookReport}
                          values={{ reportId: report.id, status: "RESOLVED" }}
                          variant="brand"
                        >
                          <Check />
                          {t("Resolved")}
                        </ActionForm>
                        <ActionForm
                          action={resolveBookReport}
                          values={{ reportId: report.id, status: "DISMISSED" }}
                          variant="ghost"
                          confirm={t("Dismiss this report without changing the text?")}
                        >
                          <X />
                          {t("Dismiss")}
                        </ActionForm>
                      </>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {report.status === "RESOLVED" ? t("Resolved") : t("Dismissed")}
                        {report.resolvedBy
                          ? ` ${t("by {name}", { name: report.resolvedBy.name })}`
                          : ""}
                        {report.resolvedAt
                          ? ` ${t("on {date}", {
                              date: formatDateTime(locale, report.resolvedAt),
                            })}`
                          : ""}
                      </span>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
