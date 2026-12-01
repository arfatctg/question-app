import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { parseQuestionPayload } from "@/lib/questions";
import { loadSectionTypes } from "@/lib/section-types";
import { requireMasterAccess } from "@/lib/session";
import { QuestionEditor } from "../question-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Edit question") };
}

export default async function EditGlobalQuestionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = await getT();
  const { id } = await params;
  await requireMasterAccess(PERMISSIONS.questionUpdate);

  const question = await db.question.findFirst({
    where: { id, institutionId: null, deletedAt: null },
    select: {
      id: true,
      type: true,
      questionTypeKey: true,
      language: true,
      status: true,
      marks: true,
      source: true,
      payload: true,
      classId: true,
      subjectId: true,
      classSubjectId: true,
      chapterId: true,
      lessonId: true,
      media: {
        orderBy: { order: "asc" },
        select: {
          media: {
            select: { id: true, url: true, mimeType: true, size: true },
          },
        },
      },
    },
  });

  if (!question) notFound();
  if (question.type === "GROUP") {
    redirect(`/master/questions/new?tab=primary&sectionId=${question.id}`);
  }

  const payload = parseQuestionPayload(question.payload);
  if (!payload) notFound();

  const [classes, sectionTypes] = await Promise.all([
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    loadSectionTypes(),
  ]);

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
        title={t("Edit question")}
        description={t("Changes apply to every institution that sees the global bank.")}
      />
      <QuestionEditor
        mode="edit"
        classes={classes}
        sectionTypes={sectionTypes}
        question={{
          id: question.id,
          type: question.type,
          questionTypeKey: question.questionTypeKey,
          language: question.language,
          status: question.status,
          marks: question.marks ?? 1,
          source: question.source,
          payload,
          classId: question.classId,
          subjectId: question.subjectId,
          classSubjectId: question.classSubjectId,
          chapterId: question.chapterId,
          lessonId: question.lessonId,
          media: question.media.map((link) => link.media),
        }}
      />
    </div>
  );
}
