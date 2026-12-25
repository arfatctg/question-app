import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { deriveExamStatus } from "@/lib/exam-status";
import { paperScopeWhere, resolvePaperScope } from "@/lib/paper-access";
import type { PaperListFilters } from "@/lib/paper-list-filters";
import { paperListWhere, parsePaperListFilters } from "@/lib/paper-list-filters";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { NewPaperDialog } from "./new-paper-dialog";
import {
  PapersBrowser,
  type ClassCard,
  type ExamCard,
  type PaperCard,
} from "./papers-browser";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Question Papers") };
}

type PaperRow = Awaited<ReturnType<typeof loadPapers>>["papers"][number];

async function loadPapers(filters: PaperListFilters) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.paperView);

  const viewer = tenantViewer(tenant);
  const scope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperView,
  );
  const institutionId = tenant.institution.id;

  const [papers, classes, exams] = await Promise.all([
    db.paper.findMany({
      where: {
        ...paperListWhere(institutionId, filters),
        ...paperScopeWhere(viewer, scope),
      },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        setName: true,
        setNameBn: true,
        paperType: true,
        status: true,
        totalMarks: true,
        updatedAt: true,
        class: { select: { id: true, name: true, level: true } },
        subject: { select: { name: true } },
        exam: {
          select: {
            id: true,
            name: true,
            academicYear: true,
            status: true,
            statusOverride: true,
            startDate: true,
            endDate: true,
          },
        },
        slot: {
          select: { paperType: true },
        },
        _count: { select: { items: true } },
      },
    }),
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    db.exam.findMany({
      where: { institutionId, deletedAt: null },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        academicYear: true,
        startDate: true,
        createdAt: true,
      },
      take: 200,
    }),
  ]);

  const currentYear = String(new Date().getFullYear());
  const years = Array.from(
    new Set([
      currentYear,
      ...exams
        .map((exam) => {
          if (exam.academicYear && /^\d{4}$/.test(exam.academicYear.trim())) {
            return exam.academicYear.trim();
          }
          if (exam.startDate) return String(exam.startDate.getUTCFullYear());
          return String(exam.createdAt.getUTCFullYear());
        })
        .filter((year): year is string => Boolean(year)),
    ]),
  ).sort((a, b) => b.localeCompare(a));

  return {
    papers,
    classes: filterClassesByEnabledLevels(
      classes,
      tenant.institution.enabledClassLevels,
    ),
    exams,
    years,
    canCreatePaper: can(tenant, PERMISSIONS.paperCreate),
    canDeletePaper: can(tenant, PERMISSIONS.paperDelete),
  };
}

export default async function PapersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parsed = parsePaperListFilters(await searchParams);
  // A class only makes sense inside an exam; stale links drop it so the
  // drill-down and the query stay in step.
  const filters: PaperListFilters = {
    ...parsed,
    classId: parsed.examId ? parsed.classId : "",
  };
  const t = await getT();
  const { papers, classes, exams, years, canCreatePaper, canDeletePaper } =
    await loadPapers(filters);

  const level = filters.examId
    ? filters.classId
      ? "papers"
      : "classes"
    : "exams";

  const levelHref = (examId?: string, classId?: string) => {
    const params = new URLSearchParams();
    if (examId) params.set("examId", examId);
    if (examId && classId) params.set("classId", classId);
    const query = params.toString();
    return query ? `/papers?${query}` : "/papers";
  };

  const hrefWithFilters = (examId?: string, classId?: string) => {
    const params = new URLSearchParams();
    if (filters.status !== "all") params.set("status", filters.status);
    if (filters.year) params.set("year", filters.year);
    if (examId) params.set("examId", examId);
    if (examId && classId) params.set("classId", classId);
    const query = params.toString();
    return query ? `/papers?${query}` : "/papers";
  };

  const examRecord = exams.find((exam) => exam.id === filters.examId);
  const classRecord = classes.find((klass) => klass.id === filters.classId);
  const examName =
    filters.examId === "none"
      ? t("No exam")
      : (examRecord?.name ?? papers[0]?.exam?.name ?? "");
  const className = classRecord?.name ?? papers[0]?.class.name ?? "";

  const now = new Date();
  const examGroups = new Map<
    string,
    {
      exam: NonNullable<PaperRow["exam"]>;
      paperCount: number;
      classIds: Set<string>;
    }
  >();
  const noExam = { paperCount: 0, classIds: new Set<string>() };
  const classGroups = new Map<
    string,
    { id: string; name: string; level: number; paperCount: number }
  >();

  for (const paper of papers) {
    const klass = classGroups.get(paper.class.id);
    if (klass) {
      klass.paperCount += 1;
    } else {
      classGroups.set(paper.class.id, {
        id: paper.class.id,
        name: paper.class.name,
        level: paper.class.level,
        paperCount: 1,
      });
    }

    if (!paper.exam) {
      noExam.paperCount += 1;
      noExam.classIds.add(paper.class.id);
      continue;
    }
    const group = examGroups.get(paper.exam.id);
    if (group) {
      group.paperCount += 1;
      group.classIds.add(paper.class.id);
    } else {
      examGroups.set(paper.exam.id, {
        exam: paper.exam,
        paperCount: 1,
        classIds: new Set([paper.class.id]),
      });
    }
  }

  const examCards: ExamCard[] = Array.from(examGroups.values()).map(
    ({ exam, paperCount, classIds }) => ({
      id: exam.id,
      name: exam.name,
      academicYear: exam.academicYear,
      status: deriveExamStatus(exam, now),
      paperCount,
      classCount: classIds.size,
      href: hrefWithFilters(exam.id),
    }),
  );
  if (noExam.paperCount > 0) {
    examCards.push({
      id: "none",
      name: t("No exam"),
      academicYear: null,
      status: null,
      paperCount: noExam.paperCount,
      classCount: noExam.classIds.size,
      href: hrefWithFilters("none"),
    });
  }

  const classCards: ClassCard[] = Array.from(classGroups.values())
    .sort((a, b) => a.level - b.level)
    .map((klass) => ({
      id: klass.id,
      name: klass.name,
      paperCount: klass.paperCount,
      href: hrefWithFilters(filters.examId, klass.id),
    }));

  const paperCards: PaperCard[] = papers.map((paper) => {
    return {
      id: paper.id,
      title: paper.title,
      setLabel: [paper.setName, paper.setNameBn].filter(Boolean).join(" / "),
      paperType: paper.paperType,
      status: paper.status,
      totalMarks: paper.totalMarks,
      updatedAt: paper.updatedAt.toISOString(),
      className: paper.class.name,
      subjectName: paper.subject.name,
      examName: paper.exam?.name ?? null,
      itemCount: paper._count.items,
    };
  });

  const drafts = papers.filter(
    (paper) => paper.status === "DRAFT" || paper.status === "IN_PROGRESS",
  ).length;

  const papersLabel = t.plural(papers.length, {
    one: "{count} paper",
    other: "{count} papers",
  });

  const title =
    level === "exams"
      ? t("Question Papers")
      : level === "classes"
        ? t("{examName} — Classes", { examName })
        : t("{examName} · {className}", { examName, className });

  return (
    <div className="flex flex-col gap-5">
      {level !== "exams" ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={levelHref(filters.classId ? filters.examId : undefined)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-surface"
          >
            <ArrowLeft className="size-3.5" />
            {filters.classId ? examName : t("Question Papers")}
          </Link>
          <nav className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Link href={levelHref()} className="hover:text-foreground">
              {t("Question Papers")}
            </Link>
            <span>/</span>
            {filters.classId ? (
              <Link
                href={levelHref(filters.examId)}
                className="hover:text-foreground"
              >
                {examName}
              </Link>
            ) : (
              <span className="font-semibold text-foreground">{examName}</span>
            )}
            {filters.classId ? (
              <>
                <span>/</span>
                <span className="font-semibold text-brand-800">
                  {className}
                </span>
              </>
            ) : null}
          </nav>
        </div>
      ) : null}

      <PageHeader
        title={title}
        description={[papersLabel, t("{count} in progress", { count: drafts })].join(
          " · ",
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canCreatePaper ? <NewPaperDialog classes={classes} /> : null}
            <Button asChild variant={canCreatePaper ? "outline" : "brand"} size="sm">
              <Link href="/exams">{t("Create from exam")}</Link>
            </Button>
          </div>
        }
      />

      <PapersBrowser
        level={level}
        exams={examCards}
        classes={classCards}
        papers={paperCards}
        examId={filters.examId}
        classId={filters.classId}
        status={filters.status}
        year={filters.year}
        years={years}
        narrowed={filters.status !== "all" || Boolean(filters.year)}
        clearHref={levelHref(filters.examId || undefined, filters.classId)}
        canDelete={canDeletePaper}
      />
    </div>
  );
}
