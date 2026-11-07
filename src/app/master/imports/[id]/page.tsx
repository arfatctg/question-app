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
import { db } from "@/lib/db";
import { commitQuestionImport } from "@/lib/import-actions";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export const metadata: Metadata = {
  title: "Import run",
};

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
        description={`${job.kind} import · ${job.totalRows} row${job.totalRows === 1 ? "" : "s"} · started ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(job.createdAt)}${job.createdBy?.name ? ` by ${job.createdBy.name}` : ""}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/master/imports">
                <ArrowLeft />
                All imports
              </Link>
            </Button>
            {job.status === "REVIEW" && readyCount > 0 ? (
              <ActionForm
                action={commitQuestionImport}
                values={{ jobId: job.id }}
                variant="brand"
                size="default"
                confirm={`Add ${readyCount} question${readyCount === 1 ? "" : "s"} to the global bank as drafts?`}
              >
                Import {readyCount} ready row{readyCount === 1 ? "" : "s"}
              </ActionForm>
            ) : null}
          </>
        }
      />

      {committed ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          Valid rows were added to the global bank as drafts.
        </div>
      ) : null}

      {job.error ? (
        <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {job.error}
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-wrap items-center gap-3 p-5 pb-0">
          <Badge variant={jobMeta.variant}>{jobMeta.label}</Badge>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {(["VALID", "INVALID", "SKIPPED", "IMPORTED"] as const).map((key) =>
              counts[key] ? (
                <span key={key}>
                  {counts[key]} {ROW_STATUS_META[key].label.toLowerCase()}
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
              aria-label="Filter rows by status"
              className="h-11 rounded-full border border-transparent bg-surface px-4 text-sm text-foreground outline-none transition focus-visible:border-border focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              <option value="">All rows</option>
              <option value="VALID">Ready to import</option>
              <option value="IMPORTED">Imported</option>
              <option value="INVALID">Invalid</option>
              <option value="SKIPPED">Skipped duplicates</option>
            </select>
            <Button type="submit" size="sm">
              Apply
            </Button>
            {status ? (
              <Button asChild variant="ghost" size="sm">
                <Link href={hrefFor("")}>Clear</Link>
              </Button>
            ) : null}
          </form>

          {rows.length === 0 ? (
            <EmptyState
              icon={FileSpreadsheet}
              title="No rows match that filter"
              description="Clear the filter to see every row in this import."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-16">Row</TableHead>
                  <TableHead>Question</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Details</TableHead>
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
                          {preview || "(no question text)"}
                        </p>
                        {placement ? (
                          <p className="text-xs text-muted-foreground">{placement}</p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </TableCell>
                      <TableCell className="max-w-xs text-sm">
                        {row.status === "IMPORTED" && row.questionId ? (
                          <Link
                            href={`/master/questions/${row.questionId}`}
                            className="hover:underline"
                          >
                            Open question
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">
                            {row.error ?? "—"}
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
                Page {currentPage} of {totalPages} · {total} row
                {total === 1 ? "" : "s"}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  asChild={currentPage > 1}
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                >
                  {currentPage > 1 ? (
                    <Link href={hrefFor(status ?? "", currentPage - 1)}>Previous</Link>
                  ) : (
                    <span>Previous</span>
                  )}
                </Button>
                <Button
                  asChild={currentPage < totalPages}
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                >
                  {currentPage < totalPages ? (
                    <Link href={hrefFor(status ?? "", currentPage + 1)}>Next</Link>
                  ) : (
                    <span>Next</span>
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
