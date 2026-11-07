import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PAPER_STATUS_LABEL, slotTargets } from "@/lib/exam-status";
import {
  canAccessPaper,
  resolvePaperScope,
  resolveQuestionScope,
} from "@/lib/paper-access";
import { toBuilderItems } from "@/lib/paper-queries";
import { parseVersionSnapshot, type PaperVersionMeta } from "@/lib/paper-types";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireTenant } from "@/lib/tenant";
import { PaperBuilder } from "./paper-builder";

export const metadata: Metadata = {
  title: "Paper builder",
};

export default async function PaperBuilderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenant = await requireTenant();
  const { id } = await params;

  const viewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
  const permissions = tenant.membership?.permissions;

  const paper = await db.paper.findFirst({
    where: {
      id,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      institutionId: true,
      title: true,
      paperType: true,
      status: true,
      totalMarks: true,
      durationMin: true,
      instructions: true,
      createdById: true,
      classId: true,
      subjectId: true,
      class: { select: { name: true } },
      subject: { select: { name: true } },
      exam: { select: { id: true, name: true, assigneeId: true, createdById: true } },
      slot: { select: { id: true, paperType: true, targetCount: true, targetMarks: true } },
      items: {
        orderBy: { position: "asc" },
        select: {
          questionId: true,
          marks: true,
          snapshot: true,
          question: {
            select: {
              id: true,
              deletedAt: true,
              type: true,
              language: true,
              marks: true,
              payload: true,
              fingerprint: true,
              source: true,
              version: true,
              classId: true,
              subjectId: true,
              classSubjectId: true,
              chapterId: true,
              lessonId: true,
              institutionId: true,
              createdById: true,
            },
          },
        },
      },
      versions: {
        orderBy: { version: "desc" },
        select: {
          id: true,
          version: true,
          reason: true,
          createdAt: true,
          snapshot: true,
          createdBy: { select: { name: true } },
        },
      },
    },
  });

  const viewScope = resolvePaperScope(viewer, permissions, PERMISSIONS.paperView);
  if (!paper || !canAccessPaper(viewer, viewScope, paper)) notFound();

  const updateScope = resolvePaperScope(viewer, permissions, PERMISSIONS.paperUpdate);
  const finalizeScope = resolvePaperScope(
    viewer,
    permissions,
    PERMISSIONS.paperFinalize,
  );
  const readOnly = paper.status === "FINALIZED";
  const canEdit =
    !readOnly && Boolean(updateScope) && canAccessPaper(viewer, updateScope, paper);
  const canFinalize =
    !readOnly &&
    Boolean(finalizeScope) &&
    canAccessPaper(viewer, finalizeScope, paper) &&
    can(tenant, PERMISSIONS.paperUpdate);
  const questionScope = resolveQuestionScope(viewer, permissions);

  const items = toBuilderItems(paper.items);
  const liveQuestionIds = paper.items
    .filter((item) => !item.question.deletedAt)
    .map((item) => item.questionId);

  const targets = paper.slot
    ? slotTargets(paper.slot)
    : { count: paper.items.length, marks: 0 };

  const versions: PaperVersionMeta[] = paper.versions.map((version) => {
    const snapshot = parseVersionSnapshot(version.snapshot);
    const totalMarks = snapshot
      ? snapshot.items.reduce((sum, item) => sum + item.marks, 0)
      : 0;
    return {
      id: version.id,
      version: version.version,
      reason: version.reason,
      createdAt: version.createdAt.toISOString(),
      createdByName: version.createdBy?.name ?? null,
      itemCount: snapshot?.items.length ?? 0,
      totalMarks,
    };
  });

  return (
    <PaperBuilder
      paper={{
        id: paper.id,
        title: paper.title,
        paperType: paper.paperType,
        status: paper.status,
        statusLabel: PAPER_STATUS_LABEL[paper.status],
        className: paper.class.name,
        subjectName: paper.subject.name,
        examId: paper.exam?.id ?? null,
        examName: paper.exam?.name ?? null,
        durationMin: paper.durationMin,
        instructions: paper.instructions ?? "",
        targetCount: paper.slot ? targets.count : null,
        targetMarks: paper.slot ? targets.marks : null,
      }}
      initialItems={items}
      liveQuestionIds={liveQuestionIds}
      versions={versions}
      canEdit={canEdit}
      canFinalize={canFinalize}
      canAddQuestions={can(tenant, PERMISSIONS.questionView)}
      canFork={can(tenant, PERMISSIONS.questionCreate)}
      questionScope={questionScope}
      userId={tenant.user.id}
      institutionId={tenant.institution.id}
    />
  );
}
