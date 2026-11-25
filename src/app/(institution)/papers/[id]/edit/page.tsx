import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getT } from "@/i18n/server";
import { generationDenial } from "@/lib/ai/generation-grant";
import { db } from "@/lib/db";
import { PAPER_STATUS_LABEL, slotTargets } from "@/lib/exam-status";
import { EMPTY_GROUP_POOL, loadGroupPool } from "@/lib/group-queries";
import {
  canAccessPaper,
  paperScopeWhere,
  resolvePaperScope,
  resolveQuestionScope,
} from "@/lib/paper-access";
import { toBuilderItems } from "@/lib/paper-queries";
import { parseVersionSnapshot, type PaperVersionMeta } from "@/lib/paper-types";
import { PERMISSIONS } from "@/lib/permissions";
import { sectionTypesForSubject } from "@/lib/section-types";
import { can, requireTenant, tenantViewer } from "@/lib/tenant";
import { resolveClassSubject } from "@/lib/taxonomy-alias";
import { PaperBuilder } from "./paper-builder";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Paper builder") };
}

export default async function PaperBuilderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = await getT();
  const tenant = await requireTenant();
  const { id } = await params;

  const viewer = tenantViewer(tenant);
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
      updatedBy: { select: { name: true } },
      classId: true,
      subjectId: true,
      setName: true,
      setNameBn: true,
      class: { select: { name: true, level: true } },
      subject: { select: { name: true } },
      exam: { select: { id: true, name: true } },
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

  // Primary papers pick their items from sections the school already saved.
  const isPrimaryPaper = paper.paperType === "MIXED";
  const groupPool = isPrimaryPaper
    ? await loadGroupPool({
        institutionId: tenant.institution.id,
        classId: paper.classId,
        subjectId: paper.subjectId,
      })
    : EMPTY_GROUP_POOL;
  const canGenerate =
    isPrimaryPaper && (await generationDenial(tenant, "curriculum")) === null;
  const sectionTypes = isPrimaryPaper
    ? await sectionTypesForSubject(paper.class.level, paper.subjectId)
    : [];

  // A class that shares another class's curriculum reads the owner's chapters.
  const classSubject = await resolveClassSubject(paper.classId, paper.subjectId);

  const [chapters, finalizedSets] = await Promise.all([
    db.chapter.findMany({
      where: classSubject
        ? { classSubjectId: classSubject.id }
        : { classSubject: { classId: paper.classId, subjectId: paper.subjectId } },
      orderBy: { order: "asc" },
      select: { id: true, title: true, titleBn: true },
    }),
    db.paper.findMany({
      where: {
        institutionId: tenant.institution.id,
        deletedAt: null,
        paperType: paper.paperType,
        classId: paper.classId,
        subjectId: paper.subjectId,
        status: "FINALIZED",
        id: { not: paper.id },
        ...paperScopeWhere(viewer, viewScope),
      },
      orderBy: { finalizedAt: "desc" },
      take: 20,
      select: {
        id: true,
        title: true,
        setName: true,
        setNameBn: true,
        totalMarks: true,
        finalizedAt: true,
        _count: { select: { items: true } },
        createdBy: { select: { name: true } },
      },
    }),
  ]);

  const updateScope = resolvePaperScope(viewer, permissions, PERMISSIONS.paperUpdate);
  const finalizeScope = resolvePaperScope(
    viewer,
    permissions,
    PERMISSIONS.paperFinalize,
  );
  const readOnly = paper.status === "FINALIZED";
  const canUpdate =
    Boolean(updateScope) && canAccessPaper(viewer, updateScope, paper);
  const canEdit = !readOnly && canUpdate;
  const canFinalize =
    !readOnly &&
    Boolean(finalizeScope) &&
    canAccessPaper(viewer, finalizeScope, paper) &&
    can(tenant, PERMISSIONS.paperUpdate);
  const deleteScope = resolvePaperScope(
    viewer,
    permissions,
    PERMISSIONS.paperDelete,
  );
  const canDelete =
    Boolean(deleteScope) && canAccessPaper(viewer, deleteScope, paper);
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
        statusLabel: t.text(PAPER_STATUS_LABEL[paper.status]),
        className: paper.class.name,
        subjectName: paper.subject.name,
        setName: paper.setName ?? "",
        setNameBn: paper.setNameBn ?? "",
        examId: paper.exam?.id ?? null,
        examName: paper.exam?.name ?? null,
        durationMin: paper.durationMin,
        instructions: paper.instructions ?? "",
        targetCount: paper.slot ? targets.count : null,
        targetMarks: paper.slot ? targets.marks : null,
      }}
      initialItems={items}
      liveQuestionIds={liveQuestionIds}
      classLevel={paper.class.level}
      sectionTypes={sectionTypes}
      groupPool={groupPool}
      canGenerate={canGenerate}
      versions={versions}
      chapters={chapters}
      finalizedSets={finalizedSets.map((set) => ({
        id: set.id,
        label: set.setName || set.setNameBn || set.title,
        itemCount: set._count.items,
        totalMarks: set.totalMarks,
        finalizedAt: set.finalizedAt?.toISOString() ?? null,
        authorName: set.createdBy?.name ?? null,
      }))}
      canEdit={canEdit}
      canFinalize={canFinalize}
      canDelete={canDelete}
      canAddQuestions={can(tenant, PERMISSIONS.questionView)}
      canFork={can(tenant, PERMISSIONS.questionCreate)}
      questionScope={questionScope}
      userId={tenant.user.id}
      institutionId={tenant.institution.id}
    />
  );
}
