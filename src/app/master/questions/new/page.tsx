import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { loadSectionTypes } from "@/lib/section-types";
import { requireMasterAccess } from "@/lib/session";
import { QuestionEditor } from "../question-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("New question") };
}

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function NewGlobalQuestionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getT();
  const params = await searchParams;
  const sectionId = first(params.sectionId) || null;
  const tab = first(params.tab) === "primary" || sectionId ? "primary" : null;

  await requireMasterAccess(
    sectionId ? PERMISSIONS.questionUpdate : PERMISSIONS.questionCreate,
  );

  const [classes, sectionTypes] = await Promise.all([
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    loadSectionTypes(),
  ]);

  const primary = tab === "primary";

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/master/questions"
        className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t("Global question bank")}
      </Link>
      <PageHeader
        title={primary ? t("Primary sections") : t("New question")}
        description={
          primary
            ? t("Sections classes 1–5 build their papers from — শব্দার্থ, মিলকরণ and so on.")
            : t("Questions saved here become available to every institution.")
        }
      />
      <QuestionEditor
        mode="create"
        classes={classes}
        sectionTypes={sectionTypes}
        initialTab={primary ? "primary" : "questions"}
        initialSectionId={sectionId}
      />
    </div>
  );
}
