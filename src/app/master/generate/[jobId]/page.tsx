import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Sparkles } from "lucide-react";
import { ExtractionReviewForm } from "@/components/questions/extraction-review-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import type { ExtractedQuestion, ExtractionOutput } from "@/lib/ai/extract";
import { db } from "@/lib/db";
import {
  commitGeneration,
  setGenerationAnswer,
  updateGenerationQuestion,
} from "@/lib/generation-actions";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export const metadata: Metadata = {
  title: "Generation review",
};

const STATUS_META = {
  QUEUED: { label: "Queued", variant: "muted" },
  PROCESSING: { label: "Writing", variant: "warning" },
  SUCCEEDED: { label: "Ready to review", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
} as const;

type GenerationOutput = ExtractionOutput & {
  classId?: string;
  classSubjectId?: string;
  label?: string;
  type?: "CQ" | "MCQ";
  amount?: number;
};

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function GenerationReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireMasterAccess(PERMISSIONS.questionGenerate);
  const { jobId } = await params;
  const query = await searchParams;

  const job = await db.aiJob.findFirst({
    where: { id: jobId, institutionId: null, kind: "GENERATE_QUESTIONS" },
    select: {
      id: true,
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

  const output = (job.output ?? {}) as Partial<GenerationOutput>;
  const questions: ExtractedQuestion[] = Array.isArray(output.questions)
    ? output.questions
    : [];
  const label = output.label ?? output.fileName ?? "Textbook chapters";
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

  const classes =
    job.status === "SUCCEEDED" && questions.length > 0
      ? await db.class.findMany({
          where: { isActive: true },
          orderBy: { level: "asc" },
          select: { id: true, name: true, nameBn: true },
        })
      : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={label}
        description={`AI generated${output.type ? ` · ${output.type}` : ""} · ${
          questions.length
        } question${questions.length === 1 ? "" : "s"} · ${createdAt}${
          job.createdBy?.name ? ` by ${job.createdBy.name}` : ""
        }${job.model ? ` · ${job.model}` : ""}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/master/generate">
                <ArrowLeft />
                All generations
              </Link>
            </Button>
            <Button asChild>
              <Link href="/master/generate">
                <Sparkles />
                Generate again
              </Link>
            </Button>
          </>
        }
      />

      {justCommitted ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {`${justCommitted} question${justCommitted === "1" ? "" : "s"} added to the global bank as drafts${
            output.skipped
              ? ` · ${output.skipped} skipped as duplicate${output.skipped === 1 ? "" : "s"}`
              : ""
          }.`}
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
          {added > 0 ? <span>{added} in the bank</span> : null}
          {job.tokensUsed ? <span>{job.tokensUsed} tokens</span> : null}
        </div>
      </div>

      {questions.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No questions were generated"
          description="Try fewer chapters or a lower amount, or check that the chapters still hold text."
        />
      ) : (
        <ExtractionReviewForm
          jobId={job.id}
          questions={questions}
          classes={classes}
          alreadyCommitted={committed}
          commit={commitGeneration}
          setAnswer={setGenerationAnswer}
          updateQuestion={updateGenerationQuestion}
          taxonomyUrl="/api/master/taxonomy"
          questionLinkBase="/master/questions"
          initialTaxonomy={
            output.classId && output.classSubjectId
              ? {
                  classId: output.classId,
                  classSubjectId: output.classSubjectId,
                }
              : undefined
          }
          editableTypes={["CQ", "MCQ"]}
        />
      )}
    </div>
  );
}
