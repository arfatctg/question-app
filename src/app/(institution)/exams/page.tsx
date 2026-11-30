import type { Metadata } from "next";
import Link from "next/link";
import {
  ClipboardList,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatCard } from "@/components/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/locales";
import { getLocale, getT } from "@/i18n/server";
import type { Translate } from "@/i18n/translate";
import { db } from "@/lib/db";
import {
  canAccessExam,
  examScopeWhere,
  limitTaxonomy,
  resolveExamScope,
  teachingLimit,
  withinTeachingLimit,
} from "@/lib/exam-access";
import {
  dateInputValue,
  deriveExamStatus,
  EXAM_STATUS_LABEL,
} from "@/lib/exam-status";
import { PERMISSIONS } from "@/lib/permissions";
import { classSubjectPairs } from "@/lib/taxonomy-alias";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { DeleteExamDialog } from "./delete-exam-dialog";
import { ExamDialog, type ExamDialogValues } from "./exam-dialog";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Exam") };
}

const statusBadge = {
  SCHEDULED: "outline",
  RUNNING: "brand",
  COMPLETED: "success",
  ARCHIVED: "muted",
} as const;

type ExamsSearch = {
  q?: string;
  status?: string;
  type?: string;
};

function dateRange(
  startDate: Date | null,
  endDate: Date | null,
  locale: Locale,
  t: Translate,
) {
  if (!startDate && !endDate) return t("No dates");
  if (startDate && !endDate) return formatDate(locale, startDate);
  if (!startDate && endDate) {
    return t("Until {date}", { date: formatDate(locale, endDate) });
  }
  return `${formatDate(locale, startDate!)} – ${formatDate(locale, endDate!)}`;
}

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<ExamsSearch>;
}) {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.examView);

  const { q = "", status = "all", type = "all" } = await searchParams;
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

  const [exams, examTypes, taxonomy] = await Promise.all([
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
            orderBy: { name: "asc" },
            select: { id: true, name: true },
          }),
          classSubjectPairs(),
        ])
      : Promise.resolve(null),
  ]);

  const classes = taxonomy?.[0] ?? [];
  const subjects = taxonomy?.[1] ?? [];
  const pairs = taxonomy?.[2] ?? [];

  const examsWithStatus = exams.map((exam) => ({
    ...exam,
    derivedStatus: deriveExamStatus(exam),
  }));

  const total = examsWithStatus.length;
  const completed = examsWithStatus.filter(
    (exam) => exam.derivedStatus === "COMPLETED",
  ).length;
  const running = examsWithStatus.filter(
    (exam) => exam.derivedStatus === "RUNNING",
  ).length;

  const needle = q.trim().toLowerCase();
  const filtered = examsWithStatus.filter((exam) => {
    if (needle && !exam.name.toLowerCase().includes(needle)) return false;
    if (status !== "all" && exam.derivedStatus !== status) return false;
    if (type !== "all" && exam.examTypeId !== type) return false;
    return true;
  });

  const hasFilters = Boolean(needle) || status !== "all" || type !== "all";

  const taxonomyOptions = limitTaxonomy(limit, classes, subjects, pairs);
  const dialogTaxonomy = { ...taxonomyOptions, examTypes };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Exams")}
        description={t(
          "Plan exams and track how many papers each class-subject slot still needs.",
        )}
      />

      <div className="grid gap-6 md:grid-cols-3">
        <StatCard label={t("Total exams created")} value={total} />
        <StatCard label={t("Completed exams")} value={completed} />
        <StatCard label={t("Running exams")} value={running} />
      </div>

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
          <h2 className="text-3xl font-semibold tracking-tight">
            {t("Examination Center")}
          </h2>
          {canCreate ? (
            <ExamDialog
              mode="create"
              {...dialogTaxonomy}
              trigger={
                <Button size="lg">
                  {t("Create Exam")}
                  <Plus />
                </Button>
              }
            />
          ) : null}
        </div>

        <form
          method="get"
          className="mb-4 flex flex-col gap-3 rounded-2xl bg-surface p-3 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="q"
              defaultValue={q}
              placeholder={t("Search exams by name")}
              className="pl-11"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:w-96">
            <Select name="status" defaultValue={status}>
              <SelectTrigger aria-label={t("Filter by status")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All statuses")}</SelectItem>
                <SelectItem value="SCHEDULED">{t("Scheduled")}</SelectItem>
                <SelectItem value="RUNNING">{t("Running")}</SelectItem>
                <SelectItem value="COMPLETED">{t("Completed")}</SelectItem>
                <SelectItem value="ARCHIVED">{t("Archived")}</SelectItem>
              </SelectContent>
            </Select>
            <Select name="type" defaultValue={type}>
              <SelectTrigger aria-label={t("Filter by exam type")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All types")}</SelectItem>
                {examTypes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" variant="outline">
            {t("Apply")}
          </Button>
        </form>

        {filtered.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={hasFilters ? t("No matching exams") : t("No exams yet")}
            description={
              hasFilters
                ? t("Try a different search term, status or exam type.")
                : t("Create your first exam to start building papers.")
            }
            action={
              !hasFilters && canCreate ? (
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
          <div className="overflow-hidden rounded-[22px] bg-white/60">
            <Table>
              <TableHeader className="bg-surface-alt">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-20">{t("SI No")}</TableHead>
                  <TableHead>{t("Exam Name")}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                  <TableHead>{t("Description")}</TableHead>
                  <TableHead>{t("Date")}</TableHead>
                  <TableHead className="w-32">{t("Action")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((exam, index) => {
                  const canEdit = canAccessExam(viewer, updateScope, exam);
                  const canDelete = canAccessExam(viewer, deleteScope, exam);
                  const values: ExamDialogValues = {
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
                      ? exam.slots.filter((slot) =>
                          withinTeachingLimit(limit, slot),
                        )
                      : exam.slots,
                  };
                  return (
                    <TableRow key={exam.id}>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {String(index + 1).padStart(2, "0")}
                      </TableCell>
                      <TableCell className="max-w-56">
                        <Link
                          href={`/exams/${exam.id}`}
                          className="block truncate font-medium text-foreground hover:underline"
                        >
                          {exam.name}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {[
                            exam.examType?.name,
                            exam.academicYear,
                            t("{papers}/{slots} papers", {
                              papers: exam._count.papers,
                              slots: exam._count.slots,
                            }),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadge[exam.derivedStatus]}>
                          {t.text(EXAM_STATUS_LABEL[exam.derivedStatus])}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-64">
                        <p className="truncate text-sm text-muted-foreground">
                          {exam.description || "—"}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {dateRange(exam.startDate, exam.endDate, locale, t)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            asChild
                            variant="ghost"
                            size="icon-sm"
                            title={t("Open exam")}
                          >
                            <Link
                              href={`/exams/${exam.id}`}
                              aria-label={t("Open exam")}
                            >
                              <Eye />
                            </Link>
                          </Button>
                          {canEdit ? (
                            <ExamDialog
                              mode="edit"
                              exam={values}
                              {...dialogTaxonomy}
                              trigger={
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  title={t("Edit exam")}
                                  aria-label={t("Edit exam")}
                                >
                                  <Pencil />
                                </Button>
                              }
                            />
                          ) : null}
                          {canDelete ? (
                            <DeleteExamDialog
                              examId={exam.id}
                              examName={exam.name}
                              trigger={
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  title={t("Delete exam")}
                                  aria-label={t("Delete exam")}
                                >
                                  <Trash2 className="text-destructive" />
                                </Button>
                              }
                            />
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
