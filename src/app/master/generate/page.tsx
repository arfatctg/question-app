import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { GeneratePanel } from "@/components/generation/generate-panel";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getLocale, getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import { loadAiConfig } from "@/lib/ai/extract";
import { webCapability } from "@/lib/ai/provider";
import {
  startCurriculumGeneration,
  startGeneration,
} from "@/lib/generation-actions";
import { listRecentGenerations } from "@/lib/generation-history";
import { PERMISSIONS } from "@/lib/permissions";
import { getBooksEnabled } from "@/lib/platform-settings";
import { requireMasterAccess } from "@/lib/session";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Generate questions") };
}

const SOURCE_TABS = [
  { key: "curriculum", label: "From curriculum", href: "/master/generate" },
  {
    key: "book",
    label: "From textbooks",
    href: "/master/generate?source=book",
  },
] as const satisfies ReadonlyArray<{
  key: string;
  label: MessageKey;
  href: string;
}>;

export default async function MasterGeneratePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  await requireMasterAccess(PERMISSIONS.questionGenerate);

  const [booksEnabled, query, recent, ai] = await Promise.all([
    getBooksEnabled(),
    searchParams,
    listRecentGenerations(null, locale),
    loadAiConfig(),
  ]);

  const source =
    booksEnabled && query.source === "book" ? "book" : "curriculum";
  const web = ai.ok
    ? webCapability(ai.config)
    : { supported: false, reason: "AI is not set up on this platform yet." };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Generate questions")}
        description={
          source === "book"
            ? t("Pick a class, subject and chapters from the published books. The AI writes new questions from that text; you review and edit every one before it enters the global bank.")
            : t("Pick a class, subject and chapters from the curriculum. The AI writes new questions from its own knowledge of the syllabus, online when you ask; you review and edit every one before it enters the global bank.")
        }
        actions={
          <Button asChild variant="outline">
            <Link href="/master/questions">
              <BookOpen />
              {t("Question bank")}
            </Link>
          </Button>
        }
      />

      {booksEnabled ? (
        <nav
          aria-label={t("Question source")}
          className="flex w-fit flex-wrap gap-1 rounded-full bg-surface p-1"
        >
          {SOURCE_TABS.map((item) => {
            const isActive = item.key === source;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "rounded-full px-4 py-2 text-sm transition",
                  isActive
                    ? "bg-white font-medium text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(item.label)}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {source === "book" ? (
        <GeneratePanel
          mode="book"
          sourcesUrl="/api/master/generate/sources"
          action={startGeneration}
          reviewBase="/master/generate"
          quota={null}
          recent={recent.filter((run) => run.source === "book")}
        />
      ) : (
        <GeneratePanel
          mode="curriculum"
          sourcesUrl="/api/master/generate/curriculum"
          action={startCurriculumGeneration}
          reviewBase="/master/generate"
          quota={null}
          recent={recent.filter((run) => run.source === "curriculum")}
          webSearchAvailable={web.supported}
          webSearchReason={web.reason ? t.text(web.reason) : undefined}
        />
      )}
    </div>
  );
}
