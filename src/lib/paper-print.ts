import type { PaperStatus, PaperType } from "@prisma/client";
import { db } from "@/lib/db";
import { groupPaperItems } from "@/lib/paper-groups";
import { toBuilderItems } from "@/lib/paper-queries";
import {
  parsePaperSectionRows,
  parseVersionSnapshot,
  type PaperBuilderItem,
  type PaperGroupSection,
} from "@/lib/paper-types";
import { sectionTypesForClassSubject } from "@/lib/section-types";

export type PaperPrintData = {
  id: string;
  title: string;
  setName: string | null;
  setNameBn: string | null;
  paperType: PaperType;
  status: PaperStatus;
  totalMarks: number;
  durationMin: number | null;
  instructions: string | null;
  className: string;
  classNameBn: string | null;
  subjectName: string;
  subjectNameBn: string | null;
  examName: string | null;
  examNameBn: string | null;
  institution: {
    name: string;
    nameBn: string | null;
    logoUrl: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    brandColor: string;
  };
  items: PaperBuilderItem[];
  /** Undefined for versions finalised before type groups existed. */
  sections?: PaperGroupSection[];
  version: number | null;
  versionId: string | null;
  versionSavedAt: string | null;
  ownership: {
    institutionId: string;
    createdById: string | null;
    classId: string;
    subjectId: string;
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
      classId: true,
      subjectId: true,
      title: true,
      setName: true,
      setNameBn: true,
      paperType: true,
      status: true,
      totalMarks: true,
      durationMin: true,
      instructions: true,
      institution: {
        select: {
          name: true,
          nameBn: true,
          logoUrl: true,
          address: true,
          phone: true,
          email: true,
          website: true,
          brandColor: true,
        },
      },
      exam: { select: { name: true, nameBn: true } },
      class: { select: { name: true, nameBn: true } },
      subject: { select: { name: true, nameBn: true } },
      sections: {
        orderBy: { order: "asc" },
        select: { title: true, payload: true },
      },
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
              sourceType: true,
              questionTypeKey: true,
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
  const items = snapshot ? snapshot.items : toBuilderItems(paper.items);

  let sections: PaperGroupSection[] | undefined;
  if (snapshot) {
    // Old finalised versions carry no groups: they print flat, as they did.
    sections = snapshot.sections;
  } else {
    const savedSections = parsePaperSectionRows(paper.sections);
    const sectionTypes = await sectionTypesForClassSubject(
      paper.classId,
      paper.subjectId,
    );
    sections = groupPaperItems(items, savedSections, sectionTypes).map(
      ({
        key,
        title,
        label,
        labelBn,
        choose,
        instruction,
        hideTitle,
        hideMarks,
        display,
      }) => ({
        key,
        title,
        label,
        labelBn,
        ...(choose != null ? { choose } : {}),
        ...(instruction ? { instruction } : {}),
        ...(hideTitle ? { hideTitle } : {}),
        ...(hideMarks ? { hideMarks } : {}),
        ...(display === "grouped" ? { display } : {}),
      }),
    );
  }

  return {
    id: paper.id,
    title: snapshot?.paper.title ?? paper.title,
    setName: snapshot?.paper.setName ?? paper.setName,
    setNameBn: snapshot?.paper.setNameBn ?? paper.setNameBn,
    paperType: paper.paperType,
    status: paper.status,
    totalMarks: snapshot?.paper.totalMarks ?? paper.totalMarks,
    durationMin:
      snapshot !== null ? snapshot.paper.durationMin : paper.durationMin,
    instructions:
      snapshot !== null ? snapshot.paper.instructions : paper.instructions,
    className: snapshot?.paper.className || paper.class.name,
    classNameBn: snapshot?.paper.classNameBn || paper.class.nameBn,
    subjectName: snapshot?.paper.subjectName || paper.subject.name,
    subjectNameBn: snapshot?.paper.subjectNameBn || paper.subject.nameBn,
    examName:
      snapshot !== null ? snapshot.paper.examName : (paper.exam?.name ?? null),
    examNameBn: snapshot?.paper.examNameBn || paper.exam?.nameBn || null,
    institution: paper.institution,
    items,
    sections,
    version: version?.version ?? null,
    versionId: version?.id ?? null,
    versionSavedAt: version ? version.createdAt.toISOString() : null,
    ownership: {
      institutionId: paper.institutionId,
      createdById: paper.createdById,
      classId: paper.classId,
      subjectId: paper.subjectId,
    },
  };
}
