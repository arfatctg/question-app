import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, FileText, ScanLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ExtractionReviewForm } from "@/components/questions/extraction-review-form";
import type { ExtractedQuestion, ExtractionOutput } from "@/lib/ai/extract";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";
import {
  commitInstitutionExtraction,
  setInstitutionExtractionAnswer,
  setInstitutionExtractionQuestion,
} from "@/lib/tenant-question-actions";

export const metadata: Metadata = {
  title: "Review scanned questions",
};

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
  const questions: ExtractedQuestion[] = Array.isArray(output.questions)
    ? output.questions
    : [];
  const fileName =
    output.fileName ??
    (job.kind === "EXTRACT_PDF" ? "Scanned paper.pdf" : "Scanned paper");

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
    : questions.filter((question) => question.valid && !question.questionId)
        .length;
  const added = questions.filter((question) => question.questionId).length;
  const needsWork = questions.length - ready - added;
  const justCommitted = first(query.committed);
  const meta = STATUS_META[job.status];
  const createdAt = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(job.createdAt);
  const isPdf = job.kind === "EXTRACT_PDF";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={fileName}
        description={`${
          isPdf ? "PDF" : "Image"
        } read · ${questions.length} question${
          questions.length === 1 ? "" : "s"
        } · ${createdAt}${job.createdBy?.name ? ` by ${job.createdBy.name}` : ""}${
          job.model ? ` · ${job.model}` : ""
        }`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/add">
                <ArrowLeft />
                Back to Add
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/add">
                <ScanLine />
                Scan another
              </Link>
            </Button>
          </>
        }
      />

      {justCommitted ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {`${justCommitted} question${justCommitted === "1" ? "" : "s"} added to your library${
            output.skipped
              ? ` · ${output.skipped} skipped as duplicate${output.skipped === 1 ? "" : "s"}`
              : ""
          }. They are ready to use in a paper.`}
        </div>
      ) : null}

      {job.error ? (
        <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {job.error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={meta.variant}>{meta.label}</Badge>
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {job.provider ? <span>{job.provider}</span> : null}
          {ready > 0 ? <span>{ready} ready to add</span> : null}
          {needsWork > 0 ? <span>{needsWork} incomplete</span> : null}
          {added > 0 ? <span>{added} in your library</span> : null}
          {job.tokensUsed ? <span>{job.tokensUsed} tokens</span> : null}
        </div>
      </div>

      {questions.length === 0 ? (
        <EmptyState
          icon={ScanLine}
          title="Nothing was extracted"
          description="Try a clearer photo or a text-based PDF, or add the questions by hand in the composer."
        />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="rounded-3xl border border-border/60 p-4">
            <p className="mb-3 text-sm font-medium">Original file</p>
            {!job.inputUrl ? (
              <p className="text-sm text-muted-foreground">
                The original file is no longer available.
              </p>
            ) : isPdf ? (
              <a
                href={job.inputUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 text-sm text-brand underline-offset-4 hover:underline"
              >
                <FileText className="size-4" />
                Open the original PDF
              </a>
            ) : (
              <a href={job.inputUrl} target="_blank" rel="noreferrer">
                <div className="relative aspect-[4/3] w-full max-w-md overflow-hidden rounded-2xl bg-surface">
                  <Image
                    src={job.inputUrl}
                    alt="Original scanned page"
                    fill
                    sizes="(max-width: 768px) 100vw, 420px"
                    className="object-contain"
                  />
                </div>
              </a>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Compare each extracted question with this file before adding it.
              Extracted text can be wrong, so check the wording, marks and
              correct answer. Only ticked questions are saved.
            </p>
          </div>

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
          />
        </div>
      )}
    </div>
  );
}
