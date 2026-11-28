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
import { PrimaryScanReview } from "@/components/primary/primary-scan-review";
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { PrimaryScanOutput } from "@/lib/ai/primary-scan";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/tenant";
import { ResumePrimaryScanPages } from "./resume-pages";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Review scanned primary paper") };
}

const STATUS_META = {
  QUEUED: { label: "Queued", variant: "muted" },
  PROCESSING: { label: "Reading", variant: "warning" },
  SUCCEEDED: { label: "Read", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
} as const;

export default async function PrimaryScanReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.questionImport);

  const { id } = await params;

  const job = await db.aiJob.findFirst({
    where: {
      id,
      institutionId: tenant.institution.id,
      kind: "SCAN_PRIMARY",
    },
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

  const output = (job.output ?? {}) as Partial<PrimaryScanOutput>;
  const sections = Array.isArray(output.sections) ? output.sections : [];
  const allowedKinds = Array.isArray(output.allowedKinds)
    ? output.allowedKinds
    : [];
  const pages = Array.isArray(output.pages) ? output.pages : [];
  const itemsFound = pages.reduce(
    (sum, page) => sum + (page.itemsFound ?? 0),
    0,
  );

  const chapters = output.classSubjectId
    ? await db.chapter.findMany({
        where: { classSubjectId: output.classSubjectId },
        orderBy: { order: "asc" },
        select: { id: true, title: true, titleBn: true },
      })
    : [];

  const committedSections = output.committedSections ?? [];
  const committed = Boolean(output.committedAt);
  const unreadPages = pages
    .filter(
      (page) =>
        page.key &&
        page.status !== "done" &&
        (page.status === "reading" ||
          page.status === "queued" ||
          page.status === "failed"),
    )
    .map((page) => ({
      index: page.index,
      label: page.fileName,
      failed: page.status === "failed",
    }));
  const meta = STATUS_META[job.status];
  const createdAt = formatDateTime(locale, job.createdAt);
  const paperName = [output.classNameBn || output.className, output.subjectNameBn || output.subjectName]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={paperName || t("Scanned primary paper")}
        description={[
          t("Primary scan"),
          t.plural(itemsFound, {
            one: "{count} item",
            other: "{count} items",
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
              <Link href="/add?tab=scan&mode=primary">
                <ScanLine />
                {t("Scan another primary paper")}
              </Link>
            </Button>
          </>
        }
      />

      {committed ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {t("This paper has been added to your Primary sections.")}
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
                          ? t("{count} items", { count: page.itemsFound ?? 0 })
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
              "Compare each item with its page before adding it. Extracted text can be wrong, so check the wording, answers and section.",
            )}
          </p>
        </div>
      ) : null}

      {unreadPages.length > 0 ? (
        <ResumePrimaryScanPages jobId={job.id} pages={unreadPages} />
      ) : null}

      {sections.length === 0 ? (
        <EmptyState
          icon={ScanLine}
          title={t("Nothing was found in this paper")}
          description={t(
            "Try a clearer photo, read the remaining pages, or add the items by hand in Primary sections.",
          )}
        />
      ) : (
        <PrimaryScanReview
          jobId={job.id}
          sections={sections}
          allowedKinds={allowedKinds}
          chapters={chapters}
          committedSections={committedSections}
          alreadyCommitted={committed}
        />
      )}
    </div>
  );
}
