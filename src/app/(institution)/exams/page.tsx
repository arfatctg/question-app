import type { Metadata } from "next";
import { ClipboardList, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/stat-card";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import {
  canAccessExam,
  examScopeWhere,
  limitTaxonomy,
  resolveExamScope,
  teachingLimit,
  withinTeachingLimit,
} from "@/lib/exam-access";
import { dateInputValue, deriveExamStatus } from "@/lib/exam-status";
import { PERMISSIONS } from "@/lib/permissions";
import { getSubscriptionClassScope } from "@/lib/subscription-access";
import { classSubjectPairs } from "@/lib/taxonomy-alias";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { ExamDialog, type ExamDialogValues } from "./exam-dialog";
import { ExamsBrowser, type ExamCardData } from "./exams-browser";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Exam") };
}

type ExamsSearch = {
  status?: string;
  type?: string;
  year?: string;
};

const EXAM_STATUSES = ["SCHEDULED", "RUNNING", "COMPLETED", "ARCHIVED"];

function examSessionYear(exam: {
  academicYear: string | null;
  startDate: Date | null;
  createdAt: Date;
}): string {
  if (exam.academicYear && /^\d{4}$/.test(exam.academicYear.trim())) {
    return exam.academicYear.trim();
  }
  if (exam.startDate) return String(exam.startDate.getUTCFullYear());
  return String(exam.createdAt.getUTCFullYear());
}

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<ExamsSearch>;
}) {
  const tenant = await requireTenant();
  const t = await getT();
  requirePermission(tenant, PERMISSIONS.examView);

  const { status = "all", type = "all", year: rawYear } = await searchParams;
  const institutionId = tenant.institution.id;
  const viewer = tenantViewer(tenant);

  const viewScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examView,
  );
  const updateScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examUpdate,
  );
  const deleteScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examDelete,
  );
  const canCreate = can(tenant, PERMISSIONS.examCreate);
  const needsTaxonomy = canCreate || updateScope !== null;
  const limit = teachingLimit(viewer, tenant.membership?.roleKey ?? null);

  const [exams, examTypes, taxonomy, planScope] = await Promise.all([
    db.exam.findMany({
      where: {
        institutionId,
        deletedAt: null,
        ...examScopeWhere(viewer, viewScope),
      },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        institutionId: true,
        name: true,
        nameBn: true,
        description: true,
        status: true,
        statusOverride: true,
        startDate: true,
        endDate: true,
        examTypeId: true,
        academicYear: true,
        createdAt: true,
        createdById: true,
        examType: { select: { name: true } },
        _count: {
          select: {
            slots: true,
            papers: { where: { deletedAt: null } },
          },
        },
        slots: {
          select: { classId: true, subjectId: true, paperType: true },
        },
      },
    }),
    db.examType.findMany({
      where: { isActive: true },
      orderBy: { order: "asc" },
      select: { id: true, name: true },
    }),
    needsTaxonomy
      ? Promise.all([
          db.class.findMany({
            where: { isActive: true },
            orderBy: { level: "asc" },
            select: { id: true, name: true, level: true },
          }),
          db.subject.findMany({
            where: { isActive: true },
            orderBy: [{ order: "asc" }, { name: "asc" }],
            select: { id: true, name: true },
          }),
          classSubjectPairs(),
        ])
      : Promise.resolve(null),
    getSubscriptionClassScope(institutionId),
  ]);

  const classes = filterClassesByEnabledLevels(
    taxonomy?.[0] ?? [],
    tenant.institution.enabledClassLevels,
  );
  const subjects = taxonomy?.[1] ?? [];
  const pairs = taxonomy?.[2] ?? [];

  const examsWithStatus = exams.map((exam) => ({
    ...exam,
    derivedStatus: deriveExamStatus(exam),
  }));

  const currentYear = String(new Date().getFullYear());
  const years = Array.from(
    new Set([currentYear, ...exams.map((exam) => examSessionYear(exam))]),
  ).sort((a, b) => b.localeCompare(a));

  const yearFilter =
    rawYear === "all"
      ? "all"
      : rawYear && /^\d{4}$/.test(rawYear)
        ? rawYear
        : currentYear;

  const sessionExams =
    yearFilter === "all"
      ? examsWithStatus
      : examsWithStatus.filter((exam) => examSessionYear(exam) === yearFilter);

  const total = sessionExams.length;
  const completed = sessionExams.filter(
    (exam) => exam.derivedStatus === "COMPLETED",
  ).length;
  const running = sessionExams.filter(
    (exam) => exam.derivedStatus === "RUNNING",
  ).length;

  const statusFilter = EXAM_STATUSES.includes(status) ? status : "all";
  const typeFilter = examTypes.some((item) => item.id === type) ? type : "all";
  const filtered = sessionExams.filter((exam) => {
    if (statusFilter !== "all" && exam.derivedStatus !== statusFilter) {
      return false;
    }
    if (typeFilter !== "all" && exam.examTypeId !== typeFilter) return false;
    return true;
  });
  const narrowed =
    statusFilter !== "all" ||
    typeFilter !== "all" ||
    yearFilter !== currentYear;

  const taxonomyOptions = limitTaxonomy(limit, classes, subjects, pairs);
  const dialogTaxonomy = { ...taxonomyOptions, examTypes, planScope };

  const cards: ExamCardData[] = filtered.map((exam) => {
    const canEdit = canAccessExam(viewer, updateScope, exam);
    const canDelete = canAccessExam(viewer, deleteScope, exam);
    const values: ExamDialogValues | null = canEdit
      ? {
          id: exam.id,
          name: exam.name,
          nameBn: exam.nameBn,
          description: exam.description,
          examTypeId: exam.examTypeId,
          academicYear: exam.academicYear,
          startDate: dateInputValue(exam.startDate),
          endDate: dateInputValue(exam.endDate),
          statusMode:
            exam.statusOverride && exam.status !== "ARCHIVED"
              ? exam.status
              : "AUTO",
          slots: limit
            ? exam.slots.filter((slot) => withinTeachingLimit(limit, slot))
            : exam.slots,
        }
      : null;
    return {
      id: exam.id,
      name: exam.name,
      nameBn: exam.nameBn,
      description: exam.description,
      status: exam.derivedStatus,
      academicYear: exam.academicYear,
      examTypeName: exam.examType?.name ?? null,
      paperCount: exam._count.papers,
      slotCount: exam._count.slots,
      startDate: dateInputValue(exam.startDate) || null,
      endDate: dateInputValue(exam.endDate) || null,
      canEdit,
      canDelete,
      values,
    };
  });

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title={t("Exams")}
        description={t(
          "Plan exams and track how many papers each class-subject slot still needs.",
        )}
        actions={
          canCreate ? (
            <ExamDialog
              mode="create"
              {...dialogTaxonomy}
              trigger={
                <Button variant="brand" size="sm">
                  {t("Create Exam")}
                  <Plus />
                </Button>
              }
            />
          ) : undefined
        }
      />

      <div className="hidden gap-4 md:grid md:grid-cols-3">
        <StatCard label={t("Total exams created")} value={total} />
        <StatCard label={t("Completed exams")} value={completed} />
        <StatCard label={t("Running exams")} value={running} />
      </div>

      {exams.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={t("No exams yet")}
          description={t("Create your first exam to start building papers.")}
          action={
            canCreate ? (
              <ExamDialog
                mode="create"
                {...dialogTaxonomy}
                trigger={
                  <Button variant="brand">
                    {t("Create Exam")}
                    <Plus />
                  </Button>
                }
              />
            ) : null
          }
        />
      ) : (
        <ExamsBrowser
          exams={cards}
          status={statusFilter}
          type={typeFilter}
          year={yearFilter}
          years={years}
          narrowed={narrowed}
          clearHref="/exams"
          classes={taxonomyOptions.classes}
          subjects={taxonomyOptions.subjects}
          pairs={taxonomyOptions.pairs}
          examTypes={examTypes}
          planScope={planScope}
        />
      )}
    </div>
  );
}
