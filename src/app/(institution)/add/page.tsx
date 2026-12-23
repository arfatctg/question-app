import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Library } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { loadAiConfig } from "@/lib/ai/extract";
import { generationDenial } from "@/lib/ai/generation-grant";
import { webCapability } from "@/lib/ai/provider";
import { loadVoiceConfig } from "@/lib/ai/voice";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { listRecentGenerations } from "@/lib/generation-history";
import { PERMISSIONS } from "@/lib/permissions";
import { questionCapacity, QUOTA, readQuota } from "@/lib/quota";
import { loadSectionTypes } from "@/lib/section-types";
import { can, requirePermission, requireTenant } from "@/lib/tenant";
import { AddWorkspace } from "./add-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Add Question") };
}

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function AddQuestionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.questionCreate);
  const query = await searchParams;

  const [
    allClasses,
    capacity,
    voiceQuota,
    scanQuota,
    curriculumQuota,
    booksQuota,
    generationRunQuota,
    curriculumIssue,
    booksIssue,
    generationRecent,
    ai,
    voice,
    sectionTypes,
  ] = await Promise.all([
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    questionCapacity(tenant.institution.id, 0),
    readQuota(tenant.institution.id, QUOTA.voice),
    readQuota(tenant.institution.id, QUOTA.extraction),
    readQuota(tenant.institution.id, QUOTA.generationCurriculum),
    readQuota(tenant.institution.id, QUOTA.generationBooks),
    readQuota(tenant.institution.id, QUOTA.generationRun),
    generationDenial(tenant, "curriculum"),
    generationDenial(tenant, "books"),
    listRecentGenerations(tenant.institution.id, locale),
    loadAiConfig(),
    loadVoiceConfig(),
    loadSectionTypes(),
  ]);

  const classes = filterClassesByEnabledLevels(
    allClasses,
    tenant.institution.enabledClassLevels,
  );

  const voiceAvailable =
    voice.ok && (voiceQuota.remaining === null || voiceQuota.remaining > 0);
  const resetsOn = formatDate(locale, scanQuota.periodEnd);
  const generationResetsOn = formatDate(locale, generationRunQuota.periodEnd);
  const generationSources = {
    curriculum: curriculumIssue === null,
    books: booksIssue === null,
  };
  const canGenerate = generationSources.curriculum || generationSources.books;
  const runsQuota = {
    used: generationRunQuota.used,
    limit: generationRunQuota.limit,
  };
  const generationQuota = {
    curriculum: {
      questions: { used: curriculumQuota.used, limit: curriculumQuota.limit },
      runs: runsQuota,
      resetsOn: generationResetsOn,
    },
    books: {
      questions: { used: booksQuota.used, limit: booksQuota.limit },
      runs: runsQuota,
      resetsOn: generationResetsOn,
    },
  };
  const justSaved = first(query.saved) === "1";
  const web = ai.ok
    ? webCapability(ai.config)
    : {
        supported: false,
        reason: "AI is not set up on this platform yet.",
      };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Add Question")}
        description={t(
          "Write an MCQ or CQ by hand, dictate it, or scan a printed paper. Everything is reviewed before it joins your library.",
        )}
        actions={
          <Button asChild variant="outline">
            <Link href="/library">
              <Library />
              {t("My Library")}
            </Link>
          </Button>
        }
      />

      {justSaved ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {t("Question added to your library. It is ready to use in a paper.")}
        </div>
      ) : null}

      <AddWorkspace
        classes={classes}
        sectionTypes={sectionTypes}
        voiceEnabled={voiceAvailable}
        questionUsage={{ used: capacity.used, limit: capacity.limit }}
        canScan={can(tenant, PERMISSIONS.questionImport)}
        scanConfigured={ai.ok}
        scanQuota={{
          used: scanQuota.used,
          limit: scanQuota.limit,
          remaining: scanQuota.remaining,
          resetsOn,
        }}
        canGenerate={canGenerate}
        generateConfigured={ai.ok}
        generationQuota={generationQuota}
        generationSources={generationSources}
        generationRecent={generationRecent}
        webSearchAvailable={web.supported}
        webSearchReason={web.reason ? t.text(web.reason) : undefined}
        initialTab={
          first(query.tab) === "generate"
            ? "generate"
            : first(query.tab) === "primary"
              ? "primary"
              : first(query.tab) === "scan"
                ? "scan"
                : undefined
        }
        initialScanMode={
          first(query.mode) === "primary" ? "primary" : undefined
        }
      />
    </div>
  );
}
