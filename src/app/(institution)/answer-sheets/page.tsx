import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FeatureLocked } from "@/components/institution/result-card-locked";
import { getT } from "@/i18n/server";
import { parseAnswerSheetData, type AnswerSheetData } from "@/lib/ai/answer-sheet";
import { loadAiConfig } from "@/lib/ai/provider";
import { db } from "@/lib/db";
import { paperScopeWhere, resolvePaperScope } from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { hasAnswerSheetAccess } from "@/lib/result-card-access";
import { can, requireTenant, tenantViewer } from "@/lib/tenant";
import { AnswerSheetsWorkspace } from "./answer-sheets-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Answer Sheets") };
}

export type PaperForAnswerSheet = {
  id: string;
  title: string;
  setName: string | null;
  setNameBn: string | null;
  paperType: string;
  totalMarks: number | null;
  itemCount: number;
  sessionKey: string;
  sessionLabel: string;
  examId: string;
  examName: string;
  examNameBn: string | null;
  classId: string;
  className: string;
  classNameBn: string | null;
  classLevel: number;
  subjectId: string;
  subjectName: string;
  subjectNameBn: string | null;
  subjectCode: string | null;
  cachedAnswerSheet: AnswerSheetData | null;
  isStale: boolean;
};

export default async function AnswerSheetsPage() {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.paperView) &&
    !can(tenant, PERMISSIONS.paperCreate)
  ) {
    redirect("/home?denied=1");
  }
  if (!(await hasAnswerSheetAccess(tenant.institution.id))) {
    return (
      <FeatureLocked
        title="Answer Sheet module is locked"
        description="Your current trial or plan does not include the Answer Sheet Generator. Upgrade your plan to unlock it."
      />
    );
  }

  const viewer = tenantViewer(tenant);
  const scope =
    resolvePaperScope(
      viewer,
      tenant.membership?.permissions,
      PERMISSIONS.paperView,
    ) ??
    resolvePaperScope(
      viewer,
      tenant.membership?.permissions,
      PERMISSIONS.paperCreate,
    );

  const [institution, rawPapers, aiConfig] = await Promise.all([
    db.institution.findUnique({
      where: { id: tenant.institution.id },
      select: {
        name: true,
        nameBn: true,
        address: true,
        logoUrl: true,
      },
    }),
    db.paper.findMany({
      where: {
        institutionId: tenant.institution.id,
        deletedAt: null,
        OR: [{ examId: null }, { exam: { deletedAt: null } }],
        ...paperScopeWhere(viewer, scope),
      },
      orderBy: [{ updatedAt: "desc" }],
      select: {
        id: true,
        title: true,
        setName: true,
        setNameBn: true,
        paperType: true,
        totalMarks: true,
        updatedAt: true,
        answerSheet: true,
        answerSheetSourceUpdatedAt: true,
        exam: {
          select: {
            id: true,
            name: true,
            nameBn: true,
            academicYear: true,
          },
        },
        class: {
          select: {
            id: true,
            name: true,
            nameBn: true,
            level: true,
          },
        },
        subject: {
          select: {
            id: true,
            name: true,
            nameBn: true,
            code: true,
          },
        },
        _count: {
          select: { items: true },
        },
      },
    }),
    loadAiConfig(),
  ]);

  const papers: PaperForAnswerSheet[] = rawPapers.map((p) => {
    const hasSheet = Boolean(p.answerSheet);
    const isFresh =
      hasSheet &&
      p.answerSheetSourceUpdatedAt != null &&
      p.answerSheetSourceUpdatedAt.getTime() >= p.updatedAt.getTime();
    const cachedAnswerSheet = isFresh ? parseAnswerSheetData(p.answerSheet) : null;

    return {
      id: p.id,
      title: p.title,
      setName: p.setName,
      setNameBn: p.setNameBn,
      paperType: p.paperType,
      totalMarks: p.totalMarks,
      itemCount: p._count.items,
      sessionKey:
        p.exam?.academicYear != null ? String(p.exam.academicYear) : "independent",
      sessionLabel:
        p.exam?.academicYear != null
          ? String(p.exam.academicYear)
          : "Independent",
      examId: p.exam?.id ?? "independent",
      examName: p.exam?.name ?? "Independent Papers",
      examNameBn: p.exam?.nameBn ?? null,
      classId: p.class.id,
      className: p.class.name,
      classNameBn: p.class.nameBn,
      classLevel: p.class.level,
      subjectId: p.subject.id,
      subjectName: p.subject.name,
      subjectNameBn: p.subject.nameBn,
      subjectCode: p.subject.code,
      cachedAnswerSheet,
      isStale: Boolean(hasSheet && !isFresh),
    };
  });

  return (
    <AnswerSheetsWorkspace
      papers={papers}
      institution={
        institution ?? {
          name: tenant.institution.name,
          nameBn: null,
          address: null,
          logoUrl: tenant.institution.logoUrl ?? null,
        }
      }
      aiConfigured={aiConfig.ok}
    />
  );
}
