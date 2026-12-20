import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Sparkles } from "lucide-react";
import { BackLink } from "@/components/ui/back-link";
import { GenerationProgressCard } from "@/components/generation/generation-progress-card";
import type { GenerationProgress } from "@/app/api/ai-jobs/[jobId]/progress/route";
import {
  PrimaryScanReview,
} from "@/components/primary/primary-scan-review";
import { ExtractionReviewForm } from "@/components/questions/extraction-review-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { ExtractedQuestion, ExtractionOutput } from "@/lib/ai/extract";
import type {
  PrimaryScanKind,
  PrimaryScanSectionDraft,
} from "@/lib/ai/primary-scan";
import { db } from "@/lib/db";
import {
  commitGeneration,
  setGenerationAnswer,
  updateGenerationQuestion,
} from "@/lib/generation-actions";
import { listTaxonomyChapters } from "@/lib/generation-sources";
import { commitPrimaryGeneration } from "@/lib/primary-generation-actions";
import { PERMISSIONS } from "@/lib/permissions";
import { uploadMasterReviewImage } from "@/lib/question-actions";
import { canMaster, requireMasterAccess } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Generation review") };
}

const STATUS_META = {
  QUEUED: { label: "Queued", variant: "muted" },
  PROCESSING: { label: "Writing", variant: "warning" },
  SUCCEEDED: { label: "Ready to review", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
} as const;

type GenerationOutput = ExtractionOutput & {
  classId?: string;
  classSubjectId?: string;
  chapterIds?: string[];
  lessonIds?: string[];
  difficulty?: "AUTO" | "EASY" | "MEDIUM" | "HARD";
  published?: number;
  label?: string;
  type?: "CQ" | "MCQ";
  amount?: number;
  source?: string;
  webSearchUsed?: boolean;
  notice?: string;
  types?: {
    key: string;
    label: string;
    labelBn: string;
    amount: number;
  }[];
  /** A primary curriculum run writes group sections instead of questions. */
  primary?: boolean;
  sections?: PrimaryScanSectionDraft[];
  allowedKinds?: PrimaryScanKind[];
  committedSections?: string[];
  progress?: GenerationProgress;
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
  const t = await getT();
  const locale = await getLocale();
  const session = await requireMasterAccess(PERMISSIONS.questionGenerate);
  const canPublish = canMaster(session, PERMISSIONS.questionPublish);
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
  const label = output.label ?? output.fileName ?? t("Questions");
  const committed = Boolean(output.committedAt);
  const ready = committed
    ? 0
    : questions.filter((question) => question.valid && !question.questionId)
        .length;
  const added = questions.filter((question) => question.questionId).length;
  const needsWork = questions.length - ready - added;
  const justCommitted = first(query.committed);
  const meta = STATUS_META[job.status];
  const createdAt = formatDateTime(locale, job.createdAt);

  const sections = Array.isArray(output.sections) ? output.sections : [];
  const primary = output.primary === true;
  const produced = primary
    ? sections.reduce((sum, section) => sum + section.items.length, 0)
    : questions.length;
  const typeLabels: Record<string, string> = Object.fromEntries(
    (output.types ?? []).map((item) => [item.key, item.labelBn || item.label]),
  );
  const typeLine = output.types?.length
    ? output.types.map((item) => item.labelBn || item.label).join(", ")
    : (output.type ?? null);

  const classes =
    job.status === "SUCCEEDED" && questions.length > 0
      ? await db.class.findMany({
          where: { isActive: true },
          orderBy: { level: "asc" },
          select: { id: true, name: true, nameBn: true },
        })
      : [];
  const primaryChapters =
    primary && output.classSubjectId
      ? await listTaxonomyChapters(output.classSubjectId)
      : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={label}
        description={[
          t("AI generated"),
          output.source === "curriculum" ? t("curriculum") : null,
          output.webSearchUsed ? t("web search") : null,
          typeLine,
          t.plural(produced, {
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
            <BackLink href="/master/generate">{t("All generations")}</BackLink>
            <Button asChild>
              <Link href="/master/generate">
                <Sparkles />
                {t("Generate again")}
              </Link>
            </Button>
          </>
        }
      />

      {justCommitted ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {`${
            output.published
              ? t.plural(Number(justCommitted), {
                  one: "{count} question published in the global bank",
                  other: "{count} questions published in the global bank",
                })
              : t.plural(Number(justCommitted), {
                  one: "{count} question added to the global bank as drafts",
                  other: "{count} questions added to the global bank as drafts",
                })
          }${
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

      {output.notice ? (
        <p className="text-sm text-muted-foreground">{t.text(output.notice)}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {job.provider ? <span>{job.provider}</span> : null}
          {!primary && ready > 0 ? (
            <span>{t("{count} ready to add", { count: ready })}</span>
          ) : null}
          {!primary && needsWork > 0 ? (
            <span>{t("{count} incomplete", { count: needsWork })}</span>
          ) : null}
          {!primary && added > 0 ? (
            <span>{t("{count} in the bank", { count: added })}</span>
          ) : null}
          {job.tokensUsed ? <span>{t("{count} tokens", { count: job.tokensUsed })}</span> : null}
        </div>
      </div>

      <GenerationProgressCard
        jobId={job.id}
        initialStatus={job.status}
        initialProgress={output.progress}
      />

      {primary ? (
        job.status === "SUCCEEDED" && sections.length > 0 ? (
          <PrimaryScanReview
            jobId={job.id}
            sections={sections}
            allowedKinds={output.allowedKinds ?? []}
            chapters={primaryChapters}
            committedSections={output.committedSections ?? []}
            alreadyCommitted={committed}
            commit={commitPrimaryGeneration}
            showPaper={false}
            savedHref="/master/questions/new?tab=primary"
            savedLabel={t("Open Primary sections")}
            anotherHref="/master/generate"
            anotherLabel={t("Generate again")}
          />
        ) : (
          <EmptyState
            icon={Sparkles}
            title={t("No questions were generated")}
            description={t(
              "Try fewer chapters or a lower amount, then run it again.",
            )}
          />
        )
      ) : questions.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title={t("No questions were generated")}
          description={
            output.source === "curriculum"
              ? t("Try fewer chapters or a lower amount, then run it again.")
              : t("Try fewer chapters or a lower amount, or check that the chapters still hold text.")
          }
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
          uploadImage={uploadMasterReviewImage}
          taxonomyUrl="/api/master/taxonomy"
          questionLinkBase="/master/questions"
          initialTaxonomy={
            output.classId && output.classSubjectId
              ? {
                  classId: output.classId,
                  classSubjectId: output.classSubjectId,
                  chapterId:
                    output.source === "curriculum" &&
                    output.chapterIds?.length === 1
                      ? output.chapterIds[0]
                      : null,
                  lessonId:
                    output.source === "curriculum" &&
                    output.chapterIds?.length === 1 &&
                    output.lessonIds?.length === 1
                      ? output.lessonIds[0]
                      : null,
                }
              : undefined
          }
          perQuestionPlacement={output.source === "curriculum"}
          editableTypes={["CQ", "MCQ"]}
          canPublish={canPublish}
          typeLabels={typeLabels}
        />
      )}
    </div>
  );
}
