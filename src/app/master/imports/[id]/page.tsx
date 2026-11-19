import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, FileSpreadsheet } from "lucide-react";
import type { ImportRowStatus } from "@prisma/client";
import { ActionForm } from "@/components/master/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import { db } from "@/lib/db";
import { commitQuestionImport } from "@/lib/import-actions";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Import run") };
}

const PAGE_SIZE = 25;
const ROW_STATUSES: ImportRowStatus[] = ["VALID", "INVALID", "SKIPPED", "IMPORTED"];

const JOB_STATUS_META = {
  PENDING: { label: "Pending", variant: "muted" },
  PROCESSING: { label: "Processing", variant: "warning" },
  REVIEW: { label: "Needs review", variant: "brand" },
  COMPLETED: { label: "Completed", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
} as const;

const ROW_STATUS_META = {
  PENDING: { label: "Pending", variant: "muted" },
  VALID: { label: "Ready", variant: "success" },
  INVALID: { label: "Invalid", variant: "danger" },
  IMPORTED: { label: "Imported", variant: "brand" },
  SKIPPED: { label: "Skipped", variant: "warning" },
} as const;

const COUNT_LABELS = {
  VALID: "ready",
  INVALID: "invalid",
  SKIPPED: "skipped",
  IMPORTED: "imported",
} as const satisfies Record<string, MessageKey>;

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

type StoredRaw = {
  preview?: unknown;
  draft?: { stem?: unknown };
  row?: Record<string, unknown>;
};

function describeRow(raw: unknown) {
  const stored = (raw ?? {}) as StoredRaw;
  const preview =
    typeof stored.preview === "string" && stored.preview
      ? stored.preview
      : typeof stored.draft?.stem === "string"
        ? stored.draft.stem
        : typeof stored.row?.stem === "string"
          ? stored.row.stem
          : "";
  const placement = [stored.row?.class, stored.row?.subject, stored.row?.chapter]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" · ");
  return { preview, placement };
}

export default async function ImportRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getT();
  const locale = await getLocale();
  await requireMasterAccess(PERMISSIONS.questionImport);
  const { id } = await params;
  const query = await searchParams;

  const job = await db.importJob.findFirst({
    where: { id, institutionId: null },
    select: {
      id: true,
      kind: true,
      status: true,
      fileName: true,
      totalRows: true,
      failedRows: true,
      error: true,
      createdAt: true,
      createdBy: { select: { name: true } },
      rows: { select: { status: true } },
    },
  });
  if (!job) notFound();

  const counts = job.rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.status] = (acc[row.status] ?? 0) + 1;
    return acc;
  }, {});

  const statusParam = first(query.status) as ImportRowStatus;
  const status = ROW_STATUSES.includes(statusParam) ? statusParam : undefined;

  const requestedPage = Number.parseInt(first(query.page), 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const where = { jobId: job.id, ...(status ? { status } : {}) };
  const total = await db.importRow.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  const rows = await db.importRow.findMany({
    where,
    orderBy: { rowNumber: "asc" },
    skip: (currentPage - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      rowNumber: true,
      status: true,
      error: true,
      questionId: true,
      raw: true,
    },
  });
  const jobId = job.id;

  function hrefFor(nextStatus: ImportRowStatus | "", targetPage = 1) {
    const search = new URLSearchParams();
    if (nextStatus) search.set("status", nextStatus);
    if (targetPage > 1) search.set("page", String(targetPage));
    const suffix = search.toString();
    return `/master/imports/${jobId}${suffix ? `?${suffix}` : ""}`;
  }

  const jobMeta = JOB_STATUS_META[job.status];
  const readyCount = counts.VALID ?? 0;
  const committed = first(query.committed) === "1";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={job.fileName}
        description={`${t.plural(job.totalRows, {
          one: "{kind} import · {count} row · started {date}",
          other: "{kind} import · {count} rows · started {date}",
        }, { kind: job.kind, date: formatDateTime(locale, job.createdAt) })}${
          job.createdBy?.name
            ? ` ${t("by {name}", { name: job.createdBy.name })}`
            : ""
        }`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/master/imports">
                <ArrowLeft />
                {t("All imports")}
              </Link>
            </Button>
            {job.status === "REVIEW" && readyCount > 0 ? (
              <ActionForm
                action={commitQuestionImport}
                values={{ jobId: job.id }}
                variant="brand"
                size="default"
                confirm={t.plural(readyCount, {
                  one: "Add {count} question to the global bank as drafts?",
                  other: "Add {count} questions to the global bank as drafts?",
                })}
              >
                {t.plural(readyCount, {
                  one: "Import {count} ready row",
                  other: "Import {count} ready rows",
                })}
              </ActionForm>
            ) : null}
          </>
        }
      />

      {committed ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {t("Valid rows were added to the global bank as drafts.")}
        </div>
      ) : null}

      {job.error ? (
        <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t.text(job.error)}
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-wrap items-center gap-3 p-5 pb-0">
          <Badge variant={jobMeta.variant}>{t.text(jobMeta.label)}</Badge>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {(["VALID", "INVALID", "SKIPPED", "IMPORTED"] as const).map((key) =>
              counts[key] ? (
                <span key={key}>
                  {t("{count} {status}", {
                    count: counts[key],
                    status: t(COUNT_LABELS[key]),
                  })}
                </span>
              ) : null,
            )}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-5 p-5 pt-3">
          <form method="get" className="flex flex-wrap items-center gap-2">
            <select
              name="status"
              defaultValue={status ?? ""}
              aria-label={t("Filter rows by status")}
              className="h-11 rounded-full border border-transparent bg-surface px-4 text-sm text-foreground outline-none transition focus-visible:border-border focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              <option value="">{t("All rows")}</option>
              <option value="VALID">{t("Ready to import")}</option>
              <option value="IMPORTED">{t("Imported")}</option>
              <option value="INVALID">{t("Invalid")}</option>
              <option value="SKIPPED">{t("Skipped duplicates")}</option>
            </select>
            <Button type="submit" size="sm">
              {t("Apply")}
            </Button>
            {status ? (
              <Button asChild variant="ghost" size="sm">
                <Link href={hrefFor("")}>{t("Clear")}</Link>
              </Button>
            ) : null}
          </form>

          {rows.length === 0 ? (
            <EmptyState
              icon={FileSpreadsheet}
              title={t("No rows match that filter")}
              description={t("Clear the filter to see every row in this import.")}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-16">{t("Row")}</TableHead>
                  <TableHead>{t("Question")}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                  <TableHead>{t("Details")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const meta = ROW_STATUS_META[row.status];
                  const { preview, placement } = describeRow(row.raw);
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="text-sm tabular-nums text-muted-foreground">
                        {row.rowNumber}
                      </TableCell>
                      <TableCell className="max-w-md">
                        <p className="line-clamp-2 font-medium">
                          {preview || t("(no question text)")}
                        </p>
                        {placement ? (
                          <p className="text-xs text-muted-foreground">{placement}</p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
                      </TableCell>
                      <TableCell className="max-w-xs text-sm">
                        {row.status === "IMPORTED" && row.questionId ? (
                          <Link
                            href={`/master/questions/${row.questionId}`}
                            className="hover:underline"
                          >
                            {t("Open question")}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">
                            {row.error ? t.text(row.error) : "—"}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}

          {totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {t("Page {page} of {pageCount}", { page: currentPage, pageCount: totalPages })} ·{" "}
                {t.plural(total, { one: "{count} row", other: "{count} rows" })}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  asChild={currentPage > 1}
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                >
                  {currentPage > 1 ? (
                    <Link href={hrefFor(status ?? "", currentPage - 1)}>{t("Previous")}</Link>
                  ) : (
                    <span>{t("Previous")}</span>
                  )}
                </Button>
                <Button
                  asChild={currentPage < totalPages}
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                >
                  {currentPage < totalPages ? (
                    <Link href={hrefFor(status ?? "", currentPage + 1)}>{t("Next")}</Link>
                  ) : (
                    <span>{t("Next")}</span>
                  )}
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
