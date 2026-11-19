import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";
import { QuestionEditor } from "../question-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("New question") };
}

export default async function NewGlobalQuestionPage() {
  const t = await getT();
  await requireMasterAccess(PERMISSIONS.questionCreate);

  const classes = await db.class.findMany({
    where: { isActive: true },
    orderBy: { level: "asc" },
    select: { id: true, name: true, nameBn: true },
  });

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
        title={t("New question")}
        description={t("Questions saved here become available to every institution.")}
      />
      <QuestionEditor mode="create" classes={classes} />
    </div>
  );
}
