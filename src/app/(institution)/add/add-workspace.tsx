"use client";

import * as React from "react";
import { ClipboardList, PenLine, ScanLine, Sparkles } from "lucide-react";
import {
  GeneratePanel,
  type GenerationQuotaSummary,
  type GenerationRunSummary,
} from "@/components/generation/generate-panel";
import { PrimarySectionWorkspace } from "@/components/primary/primary-section-workspace";
import {
  startInstitutionCurriculumGeneration,
  startInstitutionGeneration,
} from "@/lib/generation-actions";
import { isPrimaryLevel, type SectionTypeOption } from "@/lib/group-kinds";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";
import {
  QuestionComposer,
  type ComposerClass,
} from "./question-composer";
import { PrimaryScanPanel } from "./primary-scan-panel";
import { ScanPanel } from "./scan-panel";

type Tab = "write" | "primary" | "scan" | "generate";
type ScanMode = "senior" | "primary";
type Source = "curriculum" | "book";

export function AddWorkspace({
  classes,
  sectionTypes,
  voiceEnabled,
  questionUsage,
  canScan,
  scanConfigured,
  scanQuota,
  canGenerate,
  generateConfigured,
  generationQuota,
  generationSources,
  generationRecent,
  webSearchAvailable,
  webSearchReason,
  initialTab,
  initialScanMode,
}: {
  classes: ComposerClass[];
  sectionTypes: SectionTypeOption[];
  voiceEnabled: boolean;
  questionUsage: { used: number; limit: number | null };
  canScan: boolean;
  scanConfigured: boolean;
  scanQuota: {
    used: number;
    limit: number | null;
    remaining: number | null;
    resetsOn: string;
  };
  canGenerate: boolean;
  generateConfigured: boolean;
  generationQuota: {
    curriculum: GenerationQuotaSummary;
    books: GenerationQuotaSummary;
  };
  generationSources: { curriculum: boolean; books: boolean };
  generationRecent: GenerationRunSummary[];
  webSearchAvailable: boolean;
  webSearchReason?: string;
  initialTab?: Tab;
  initialScanMode?: ScanMode;
}) {
  const t = useT();
  const [tab, setTab] = React.useState<Tab>(initialTab ?? "write");
  const [scanMode, setScanMode] = React.useState<ScanMode>(
    initialScanMode ?? "senior",
  );
  const [source, setSource] = React.useState<Source>(
    generationSources.curriculum ? "curriculum" : "book",
  );
  const primaryClasses = classes.filter((item) => isPrimaryLevel(item.level));

  const tabs: { value: Tab; label: string; icon: typeof PenLine }[] = [
    { value: "write", label: t("Write a question"), icon: PenLine },
    { value: "primary", label: t("Primary"), icon: ClipboardList },
    ...(canScan
      ? [{ value: "scan" as const, label: t("Scan a paper"), icon: ScanLine }]
      : []),
    ...(canGenerate
      ? [
          {
            value: "generate" as const,
            label: t("Generate with AI"),
            icon: Sparkles,
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      {tabs.length > 1 ? (
        <div
          className="inline-flex w-fit flex-wrap rounded-full bg-surface p-1"
          role="tablist"
          aria-label={t("How to add a question")}
        >
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => setTab(item.value)}
              className={cn(
                "flex items-center gap-2 rounded-full px-5 py-2 text-sm transition",
                tab === item.value
                  ? "bg-white font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <item.icon className="size-4" />
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <div role="tabpanel" hidden={tab !== "write"}>
        <QuestionComposer
          classes={classes.filter((item) => !isPrimaryLevel(item.level))}
          voiceEnabled={voiceEnabled}
          questionUsage={questionUsage}
        />
      </div>

      {tab === "primary" ? (
        <div role="tabpanel">
          <PrimarySectionWorkspace
            scope="institution"
            classes={primaryClasses}
            sectionTypes={sectionTypes}
            taxonomyApi="/api/taxonomy"
            mode="add"
          />
        </div>
      ) : null}

      {canScan ? (
        <div role="tabpanel" hidden={tab !== "scan"}>
          <div className="mb-4 inline-flex w-fit rounded-full bg-surface p-1">
            {(
              [
                { key: "senior", label: t("Classes 6–12") },
                { key: "primary", label: t("Classes Play–5") },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setScanMode(item.key)}
                aria-pressed={scanMode === item.key}
                className={cn(
                  "rounded-full px-4 py-1.5 text-sm transition",
                  scanMode === item.key
                    ? "bg-white font-medium text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div hidden={scanMode !== "senior"}>
            <ScanPanel
              classes={classes}
              sectionTypes={sectionTypes}
              configured={scanConfigured}
              quota={scanQuota}
            />
          </div>
          <div hidden={scanMode !== "primary"}>
            <PrimaryScanPanel
              classes={primaryClasses}
              sectionTypes={sectionTypes}
              configured={scanConfigured}
              quota={scanQuota}
            />
          </div>
        </div>
      ) : null}

      {canGenerate ? (
        <div role="tabpanel" hidden={tab !== "generate"}>
          {generateConfigured ? (
            <div className="flex flex-col gap-4">
              {generationSources.curriculum && generationSources.books ? (
                <div className="inline-flex w-fit rounded-full bg-surface p-1">
                  {(
                    [
                      { key: "curriculum", label: t("From curriculum") },
                      { key: "book", label: t("From textbooks") },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSource(item.key)}
                      aria-pressed={source === item.key}
                      className={cn(
                        "rounded-full px-4 py-1.5 text-sm transition",
                        source === item.key
                          ? "bg-white font-medium text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}

              <GeneratePanel
                mode={source}
                sourcesUrl={
                  source === "book"
                    ? "/api/generate/sources"
                    : "/api/generate/curriculum"
                }
                action={
                  source === "book"
                    ? startInstitutionGeneration
                    : startInstitutionCurriculumGeneration
                }
                reviewBase="/add/generate"
                quota={
                  source === "book"
                    ? generationQuota.books
                    : generationQuota.curriculum
                }
                recent={generationRecent.filter(
                  (run) => run.source === source,
                )}
                webSearchAvailable={webSearchAvailable}
                webSearchReason={webSearchReason}
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-border/60 bg-surface px-4 py-6 text-sm text-muted-foreground">
              {t(
                "AI generation is not set up on this platform yet. Ask the platform team to add an AI provider key.",
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
