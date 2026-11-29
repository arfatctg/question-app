import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ScanLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { ExtractedQuestion, ExtractionOutput } from "@/lib/ai/extract";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import {
  commitExtraction,
  setExtractionAnswer,
  updateExtractionQuestion,
} from "@/lib/extract-actions";
import { uploadMasterReviewImage } from "@/lib/question-actions";
import { requireMasterAccess } from "@/lib/session";
import { ExtractionReviewForm } from "@/components/questions/extraction-review-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Extraction review") };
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

export default async function ExtractionReviewPage({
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

  const job = await db.aiJob.findFirst({
    where: {
      id,
      institutionId: null,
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
      createdAt: true,
      createdBy: { select: { name: true } },
    },
  });
  if (!job) notFound();

  const output = (job.output ?? {}) as Partial<ExtractionOutput>;
  const questions: ExtractedQuestion[] = Array.isArray(output.questions)
    ? output.questions
    : [];
  const fileName =
    output.fileName ??
    (job.kind === "EXTRACT_PDF" ? t("Scanned paper.pdf") : t("Scanned paper"));

  const classes =
    job.status === "SUCCEEDED" && questions.length > 0
      ? await db.class.findMany({
          where: { isActive: true },
          orderBy: { level: "asc" },
          select: { id: true, name: true, nameBn: true },
        })
      : [];

  const committed = Boolean(output.committedAt);
  const ready = committed
    ? 0
    : questions.filter((question) => question.valid && !question.questionId).length;
  const added = questions.filter((question) => question.questionId).length;
  const needsWork = questions.length - ready - added;
  const justCommitted = first(query.committed);
  const meta = STATUS_META[job.status];
  const createdAt = formatDateTime(locale, job.createdAt);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={fileName}
        description={`${t.plural(questions.length, {
          one: "{kind} extraction · {count} question read · {date}",
          other: "{kind} extraction · {count} questions read · {date}",
        }, {
          kind: job.kind === "EXTRACT_PDF" ? t("PDF") : t("Image"),
          date: createdAt,
        })}${
          job.createdBy?.name
            ? ` ${t("by {name}", { name: job.createdBy.name })}`
            : ""
        }${job.model ? ` · ${job.model}` : ""}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/master/imports">
                <ArrowLeft />
                {t("All imports")}
              </Link>
            </Button>
            <Button asChild>
              <Link href="/master/imports">
                <ScanLine />
                {t("Extract another")}
              </Link>
            </Button>
          </>
        }
      />

      {justCommitted ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {`${t.plural(Number(justCommitted), {
            one: "{count} question added to the global bank as drafts",
            other: "{count} questions added to the global bank as drafts",
          })}${
            output.skipped
              ? ` · ${t.plural(output.skipped, {
                  one: "{count} skipped as duplicate",
                  other: "{count} skipped as duplicates",
                })}`
              : ""
          }.`}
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
          {ready > 0 ? <span>{t("{count} ready to add", { count: ready })}</span> : null}
          {needsWork > 0 ? <span>{t("{count} incomplete", { count: needsWork })}</span> : null}
          {added > 0 ? <span>{t("{count} in the bank", { count: added })}</span> : null}
          {job.tokensUsed ? <span>{t("{count} tokens", { count: job.tokensUsed })}</span> : null}
        </div>
      </div>

      {questions.length === 0 ? (
        <EmptyState
          icon={ScanLine}
          title={t("Nothing was extracted")}
          description={t("Try a clearer photo or a text-based PDF, or add the questions by hand.")}
        />
      ) : (
        <ExtractionReviewForm
          jobId={job.id}
          questions={questions}
          classes={classes}
          alreadyCommitted={Boolean(output.committedAt)}
          commit={commitExtraction}
          setAnswer={setExtractionAnswer}
          updateQuestion={updateExtractionQuestion}
          uploadImage={uploadMasterReviewImage}
          taxonomyUrl="/api/master/taxonomy"
          questionLinkBase="/master/questions"
        />
      )}
    </div>
  );
}
