import type { PaperStatus, PaperType } from "@prisma/client";
import { db } from "@/lib/db";
import { toBuilderItems } from "@/lib/paper-queries";
import { parseVersionSnapshot, type PaperBuilderItem } from "@/lib/paper-types";

export type PaperPrintData = {
  id: string;
  title: string;
  paperType: PaperType;
  status: PaperStatus;
  totalMarks: number;
  durationMin: number | null;
  instructions: string | null;
  className: string;
  subjectName: string;
  examName: string | null;
  institution: {
    name: string;
    logoUrl: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    brandColor: string;
  };
  items: PaperBuilderItem[];
  version: number | null;
  versionId: string | null;
  versionSavedAt: string | null;
  ownership: {
    institutionId: string;
    createdById: string | null;
    exam: { assigneeId: string | null; createdById: string | null } | null;
  };
};

export async function getPaperPrintData(
  paperId: string,
  options: { versionId?: string | null } = {},
): Promise<PaperPrintData | null> {
  const paper = await db.paper.findFirst({
    where: { id: paperId, deletedAt: null },
    select: {
      id: true,
      institutionId: true,
      createdById: true,
      title: true,
      paperType: true,
      status: true,
      totalMarks: true,
      durationMin: true,
      instructions: true,
      institution: {
        select: {
          name: true,
          logoUrl: true,
          address: true,
          phone: true,
          email: true,
          website: true,
          brandColor: true,
        },
      },
      exam: {
        select: { name: true, assigneeId: true, createdById: true },
      },
      class: { select: { name: true } },
      subject: { select: { name: true } },
      items: {
        orderBy: { position: "asc" },
        select: {
          questionId: true,
          marks: true,
          snapshot: true,
          question: {
            select: {
              id: true,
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
    },
  });

  if (!paper) return null;

  const version = options.versionId
    ? await db.paperVersion.findFirst({
        where: { id: options.versionId, paperId },
        select: { id: true, version: true, snapshot: true, createdAt: true },
      })
    : paper.status === "FINALIZED"
      ? await db.paperVersion.findFirst({
          where: { paperId },
          orderBy: { version: "desc" },
          select: { id: true, version: true, snapshot: true, createdAt: true },
        })
      : null;

  const snapshot = version ? parseVersionSnapshot(version.snapshot) : null;

  return {
    id: paper.id,
    title: snapshot?.paper.title ?? paper.title,
    paperType: paper.paperType,
    status: paper.status,
    totalMarks: snapshot?.paper.totalMarks ?? paper.totalMarks,
    durationMin:
      snapshot !== null ? snapshot.paper.durationMin : paper.durationMin,
    instructions:
      snapshot !== null ? snapshot.paper.instructions : paper.instructions,
    className: snapshot?.paper.className || paper.class.name,
    subjectName: snapshot?.paper.subjectName || paper.subject.name,
    examName:
      snapshot !== null ? snapshot.paper.examName : (paper.exam?.name ?? null),
    institution: paper.institution,
    items: snapshot ? snapshot.items : toBuilderItems(paper.items),
    version: version?.version ?? null,
    versionId: version?.id ?? null,
    versionSavedAt: version ? version.createdAt.toISOString() : null,
    ownership: {
      institutionId: paper.institutionId,
      createdById: paper.createdById,
      exam: paper.exam,
    },
  };
}
