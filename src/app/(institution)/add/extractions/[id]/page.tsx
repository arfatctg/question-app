import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  ScanLine,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ExtractionReviewForm } from "@/components/questions/extraction-review-form";
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import {
  extractionQuestions,
  type ExtractedQuestion,
  type ExtractionOutput,
} from "@/lib/ai/extract";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";
import {
  commitInstitutionExtraction,
  setInstitutionExtractionAnswer,
  setInstitutionExtractionQuestion,
  uploadInstitutionReviewImage,
} from "@/lib/tenant-question-actions";
import { ResumeScanPages } from "./resume-pages";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Review scanned questions") };
}

const STATUS_META = {
  QUEUED: { label: "Queued", variant: "muted" },
  PROCESSING: { label: "Reading", variant: "warning" },
  SUCCEEDED: { label: "Read", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
} as const;

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function TenantExtractionReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.questionImport);

  const { id } = await params;
  const query = await searchParams;

  const job = await db.aiJob.findFirst({
    where: {
      id,
      institutionId: tenant.institution.id,
      kind: { in: ["EXTRACT_IMAGE", "EXTRACT_PDF"] },
    },
    select: {
      id: true,
      kind: true,
      status: true,
      provider: true,
      model: true,
      tokensUsed: true,
      error: true,
      output: true,
      inputUrl: true,
      createdAt: true,
      createdBy: { select: { name: true } },
    },
  });
  if (!job) notFound();

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const questions: ExtractedQuestion[] = extractionQuestions(output);
  const pages = Array.isArray(output.pages) ? output.pages : [];
  const fileName =
    output.fileName ??
    (job.kind === "EXTRACT_PDF"
      ? t("Scanned paper.pdf")
      : t("Scanned paper"));

  const classes =
    questions.length > 0
      ? await db.class.findMany({
          where: { isActive: true },
          orderBy: { level: "asc" },
          select: { id: true, name: true, nameBn: true },
        })
      : [];

  const typeLabels = Object.fromEntries(
    (output.types ?? []).map((type) => [type.key, type.labelBn || type.label]),
  );
  const initialTaxonomy =
    output.classId && output.classSubjectId
      ? { classId: output.classId, classSubjectId: output.classSubjectId }
      : undefined;

  const committed = Boolean(output.committedAt);
  const ready = questions.filter(
    (question) => question.valid && !question.questionId,
  ).length;
  const added = questions.filter((question) => question.questionId).length;
  const inLibrary = questions.filter(
    (question) => question.questionId && question.unlisted !== true,
  ).length;
  const inPaper = questions.filter(
    (question) => question.questionId && question.savedToPaper,
  ).length;
  const needsWork = questions.length - ready - added;
  const unreadPages = pages
    .filter(
      (page) =>
        page.key &&
        !(page.questions && page.questions.length > 0) &&
        (page.status === "reading" ||
          page.status === "queued" ||
          page.status === "failed"),
    )
    .map((page) => ({
      index: page.index,
      label: page.fileName,
      failed: page.status === "failed",
    }));
  const justCommitted = first(query.committed);
  const meta = STATUS_META[job.status];
  const createdAt = formatDateTime(locale, job.createdAt);
  const isPdf = job.kind === "EXTRACT_PDF";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={fileName}
        description={[
          t(isPdf ? "PDF read" : "Image read"),
          output.className && output.subjectName
            ? `${output.className} · ${output.subjectName}`
            : null,
          t.plural(questions.length, {
            one: "{count} question",
            other: "{count} questions",
          }),
          createdAt,
          job.createdBy?.name
            ? t("by {name}", { name: job.createdBy.name })
            : null,
          job.model ?? null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/add">
                <ArrowLeft />
                {t("Back to Add")}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/add">
                <ScanLine />
                {t("Scan another")}
              </Link>
            </Button>
          </>
        }
      />

      {output.imageCapture ? (
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
          {t(
            "Pictures were cropped from each page and placed inside their question. Open a question to check them.",
          )}
        </p>
      ) : null}

      {justCommitted ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {t(
            "{count} questions added to your library{skipped}. They are ready to use in a paper.",
            {
              count: justCommitted,
              skipped: output.skipped
                ? ` · ${
                    output.skipped === 1
                      ? t("{count} skipped as duplicate", {
                          count: output.skipped,
                        })
                      : t("{count} skipped as duplicates", {
                          count: output.skipped,
                        })
                  }`
                : "",
            },
          )}
        </div>
      ) : null}

      {job.error ? (
        <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t.text(job.error)}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {job.provider ? <span>{job.provider}</span> : null}
          {ready > 0 ? (
            <span>{t("{count} ready to add", { count: ready })}</span>
          ) : null}
          {needsWork > 0 ? (
            <span>{t("{count} incomplete", { count: needsWork })}</span>
          ) : null}
          {inLibrary > 0 ? (
            <span>{t("{count} in your library", { count: inLibrary })}</span>
          ) : null}
          {inPaper > 0 ? (
            <span>{t("{count} in a paper", { count: inPaper })}</span>
          ) : null}
          {job.tokensUsed ? (
            <span>{t("{count} tokens", { count: job.tokensUsed })}</span>
          ) : null}
        </div>
      </div>

      {pages.length > 0 ? (
        <div className="rounded-3xl border border-border/60 p-4">
          <p className="mb-3 text-sm font-medium">{t("Scanned pages")}</p>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pages.map((page) => {
              const count = page.questions?.length ?? 0;
              const isPageImage = Boolean(
                page.url && page.mimeType.startsWith("image/"),
              );
              return (
                <li
                  key={page.index}
                  className="flex items-center gap-3 rounded-2xl border border-border/60 p-2"
                >
                  {isPageImage && page.url ? (
                    <a
                      href={page.url}
                      target="_blank"
                      rel="noreferrer"
                      className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-surface"
                    >
                      <Image
                        src={page.url}
                        alt={t("Page {number}", { number: page.index + 1 })}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    </a>
                  ) : (
                    <div className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-surface">
                      <FileText className="size-5 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">
                        {t("Page {number}", { number: page.index + 1 })}
                      </span>
                      <Badge
                        variant={
                          page.status === "done"
                            ? "success"
                            : page.status === "failed"
                              ? "danger"
                              : "muted"
                        }
                      >
                        {page.status === "done"
                          ? t.plural(count, {
                              one: "{count} question",
                              other: "{count} questions",
                            })
                          : page.status === "failed"
                            ? t("Failed")
                            : page.status === "reading"
                              ? t("Reading…")
                              : t("Waiting")}
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {page.fileName}
                    </p>
                    {page.error ? (
                      <p className="text-xs text-destructive">
                        {t.text(page.error)}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">
            {t(
              "Compare each extracted question with its page before adding it. Extracted text can be wrong, so check the wording, marks and correct answer. Only ticked questions are saved.",
            )}
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-border/60 p-4">
          <p className="mb-3 text-sm font-medium">{t("Original file")}</p>
          {!job.inputUrl ? (
            <p className="text-sm text-muted-foreground">
              {t("The original file is no longer available.")}
            </p>
          ) : isPdf ? (
            <a
              href={job.inputUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 text-sm text-brand underline-offset-4 hover:underline"
            >
              <FileText className="size-4" />
              {t("Open the original PDF")}
            </a>
          ) : (
            <a href={job.inputUrl} target="_blank" rel="noreferrer">
              <div className="relative aspect-[4/3] w-full max-w-md overflow-hidden rounded-2xl bg-surface">
                <Image
                  src={job.inputUrl}
                  alt={t("Original scanned page")}
                  fill
                  sizes="(max-width: 768px) 100vw, 420px"
                  className="object-contain"
                />
              </div>
            </a>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            {t(
              "Compare each extracted question with this file before adding it. Extracted text can be wrong, so check the wording, marks and correct answer. Only ticked questions are saved.",
            )}
          </p>
        </div>
      )}

      {unreadPages.length > 0 ? (
        <ResumeScanPages jobId={job.id} pages={unreadPages} />
      ) : null}

      {questions.length === 0 ? (
        <EmptyState
          icon={ScanLine}
          title={t("Nothing was extracted")}
          description={t(
            "Try a clearer photo or a text-based PDF, or add the questions by hand in the composer.",
          )}
        />
      ) : (
        <ExtractionReviewForm
          jobId={job.id}
          questions={questions}
          classes={classes}
          alreadyCommitted={committed}
          commit={commitInstitutionExtraction}
          setAnswer={setInstitutionExtractionAnswer}
          updateQuestion={setInstitutionExtractionQuestion}
          taxonomyUrl="/api/taxonomy"
          submitTarget="library"
          typeLabels={typeLabels}
          types={output.types ?? []}
          initialTaxonomy={initialTaxonomy}
          editableTypes={["CQ", "MCQ"]}
          perQuestionPlacement
          paperPlacement
          uploadImage={uploadInstitutionReviewImage}
        />
      )}
    </div>
  );
}
