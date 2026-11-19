import type { Metadata } from "next";
import Link from "next/link";
import { FileSpreadsheet, ScanLine } from "lucide-react";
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
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";
import { ExtractUploadForm } from "./extract-form";
import { ImportUploadForm } from "./upload-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Imports") };
}

const STATUS_META = {
  PENDING: { label: "Pending", variant: "muted" },
  PROCESSING: { label: "Processing", variant: "warning" },
  REVIEW: { label: "Needs review", variant: "brand" },
  COMPLETED: { label: "Completed", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
} as const;

const EXTRACTION_META = {
  QUEUED: { label: "Queued", variant: "muted" },
  PROCESSING: { label: "Reading", variant: "warning" },
  SUCCEEDED: { label: "Ready for review", variant: "brand" },
  FAILED: { label: "Failed", variant: "danger" },
} as const;

type ExtractionSummary = {
  fileName?: string;
  questions?: { valid: boolean; questionId: string | null }[];
  committedAt?: string;
  imported?: number;
};

export default async function ImportsPage() {
  const t = await getT();
  const locale = await getLocale();
  await requireMasterAccess(PERMISSIONS.questionImport);

  const [jobs, extractions] = await Promise.all([
    db.importJob.findMany({
      where: { institutionId: null },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        kind: true,
        status: true,
        fileName: true,
        totalRows: true,
        processedRows: true,
        failedRows: true,
        createdAt: true,
        createdBy: { select: { name: true } },
        _count: { select: { rows: true } },
      },
    }),
    db.aiJob.findMany({
      where: {
        institutionId: null,
        kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        kind: true,
        status: true,
        error: true,
        output: true,
        createdAt: true,
        createdBy: { select: { name: true } },
      },
    }),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Imports")}
        description={t("Bulk-load questions from CSV or XLSX, or send a photo of a printed paper. Every row and every extracted question is reviewed before it reaches the global bank.")}
        actions={
          <Button asChild variant="outline">
            <Link href="/master/questions">{t("Back to question bank")}</Link>
          </Button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader className="p-5 pb-2">
              <h2 className="text-xl font-medium">{t("Import history")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("Open a run to review row-level errors and commit the valid rows.")}
              </p>
            </CardHeader>
            <CardContent className="p-0">
              {jobs.length === 0 ? (
                <div className="p-5 pt-0">
                  <EmptyState
                    icon={FileSpreadsheet}
                    title={t("No imports yet")}
                    description={t("Upload your first spreadsheet to see validation results here.")}
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>{t("File")}</TableHead>
                      <TableHead>{t("Status")}</TableHead>
                      <TableHead>{t("Rows")}</TableHead>
                      <TableHead>{t("Created")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {jobs.map((job) => {
                      const meta = STATUS_META[job.status];
                      return (
                        <TableRow key={job.id}>
                          <TableCell>
                            <Link
                              href={`/master/imports/${job.id}`}
                              className="font-medium hover:underline"
                            >
                              {job.fileName}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {job.kind} ·{" "}
                              {job.createdBy?.name ?? t("Deleted user")}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">
                            {t("{rows} of {total}", { rows: job._count.rows, total: job.totalRows })}
                            {job.failedRows > 0 ? (
                              <span className="text-destructive">
                                {" "}
                                · {t("{count} failed", { count: job.failedRows })}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-sm whitespace-nowrap">
                            {formatDateTime(locale, job.createdAt)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-5 pb-2">
              <h2 className="text-xl font-medium">{t("Extractions")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("Photos and PDFs that were read by the AI. Open one to pick the questions that enter the bank.")}
              </p>
            </CardHeader>
            <CardContent className="p-0">
              {extractions.length === 0 ? (
                <div className="p-5 pt-0">
                  <EmptyState
                    icon={ScanLine}
                    title={t("No extractions yet")}
                    description={t("Send a photo or PDF of a question paper to see what the AI read here.")}
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>{t("File")}</TableHead>
                      <TableHead>{t("Status")}</TableHead>
                      <TableHead>{t("Questions")}</TableHead>
                      <TableHead>{t("Created")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {extractions.map((job) => {
                      const summary = (job.output ?? {}) as ExtractionSummary;
                      const questions = Array.isArray(summary.questions)
                        ? summary.questions
                        : [];
                      const added =
                        summary.imported ??
                        questions.filter((question) => question.questionId).length;
                      const meta = summary.committedAt
                        ? { label: "Added", variant: "success" as const }
                        : EXTRACTION_META[job.status];

                      return (
                        <TableRow key={job.id}>
                          <TableCell>
                            <Link
                              href={`/master/imports/extractions/${job.id}`}
                              className="font-medium hover:underline"
                            >
                              {summary.fileName ??
                                (job.kind === "EXTRACT_PDF"
                                  ? t("Scanned paper.pdf")
                                  : t("Scanned paper"))}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {job.kind === "EXTRACT_PDF" ? t("PDF") : t("Image")} ·{" "}
                              {job.createdBy?.name ?? t("Deleted user")}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">
                            {questions.length > 0 ? (
                              <>
                                {t("{count} read", { count: questions.length })}
                                {added > 0 ? (
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · {t("{count} added", { count: added })}
                                  </span>
                                ) : null}
                              </>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                            {job.error ? (
                              <p className="line-clamp-1 text-xs text-destructive">
                                {t.text(job.error)}
                              </p>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-sm whitespace-nowrap">
                            {formatDateTime(locale, job.createdAt)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          <Card className="h-fit">
            <CardHeader className="p-5 pb-2">
              <h2 className="text-xl font-medium">{t("New import")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("Columns are matched by name, so order does not matter. Class, subject, chapter and lesson must already exist in the taxonomy.")}
              </p>
            </CardHeader>
            <CardContent className="p-5 pt-3">
              <ImportUploadForm />
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader className="p-5 pb-2">
              <h2 className="text-xl font-medium">{t("Extract from a photo")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("Send a picture or PDF of a printed paper. The AI reads every question, and you choose what to add.")}
              </p>
            </CardHeader>
            <CardContent className="p-5 pt-3">
              <ExtractUploadForm />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
