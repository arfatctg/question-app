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
import { db } from "@/lib/db";
import {
  canAccessExam,
  examScopeWhere,
  resolveExamScope,
  type ExamViewer,
} from "@/lib/exam-access";
import {
  dateInputValue,
  deriveExamStatus,
  EXAM_STATUS_LABEL,
} from "@/lib/exam-status";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requirePermission, requireTenant } from "@/lib/tenant";
import { DeleteExamDialog } from "./delete-exam-dialog";
import { ExamDialog, type ExamDialogValues } from "./exam-dialog";

export const metadata: Metadata = {
  title: "Exam",
};

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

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

function dateRange(startDate: Date | null, endDate: Date | null) {
  if (!startDate && !endDate) return "No dates";
  if (startDate && !endDate) return dateFormatter.format(startDate);
  if (!startDate && endDate) return `Until ${dateFormatter.format(endDate)}`;
  return `${dateFormatter.format(startDate!)} – ${dateFormatter.format(endDate!)}`;
}

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<ExamsSearch>;
}) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.examView);

  const { q = "", status = "all", type = "all" } = await searchParams;
  const institutionId = tenant.institution.id;
  const viewer: ExamViewer = {
    userId: tenant.user.id,
    institutionId,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };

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
        description: true,
        status: true,
        statusOverride: true,
        startDate: true,
        endDate: true,
        examTypeId: true,
        academicYear: true,
        createdById: true,
        assigneeId: true,
        examType: { select: { name: true } },
        assignee: { select: { name: true } },
        _count: { select: { slots: true, papers: true } },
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
            select: { id: true, name: true },
          }),
          db.subject.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            select: { id: true, name: true },
          }),
          db.classSubject.findMany({
            where: { isActive: true },
            select: { classId: true, subjectId: true },
          }),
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

  const dialogTaxonomy = { classes, subjects, pairs, examTypes };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Exams"
        description="Plan exams and track how many papers each class-subject slot still needs."
      />

      <div className="grid gap-6 md:grid-cols-3">
        <StatCard label="Total exams created" value={total} />
        <StatCard label="Completed exams" value={completed} />
        <StatCard label="Running exams" value={running} />
      </div>

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
          <h2 className="text-3xl font-semibold tracking-tight">
            Examination Center
          </h2>
          {canCreate ? (
            <ExamDialog
              mode="create"
              {...dialogTaxonomy}
              trigger={
                <Button size="lg">
                  Create Exam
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
              placeholder="Search exams by name"
              className="pl-11"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:w-96">
            <Select name="status" defaultValue={status}>
              <SelectTrigger aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="SCHEDULED">Scheduled</SelectItem>
                <SelectItem value="RUNNING">Running</SelectItem>
                <SelectItem value="COMPLETED">Completed</SelectItem>
                <SelectItem value="ARCHIVED">Archived</SelectItem>
              </SelectContent>
            </Select>
            <Select name="type" defaultValue={type}>
              <SelectTrigger aria-label="Filter by exam type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                {examTypes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" variant="outline">
            Apply
          </Button>
        </form>

        {filtered.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={hasFilters ? "No matching exams" : "No exams yet"}
            description={
              hasFilters
                ? "Try a different search term, status or exam type."
                : "Create your first exam to start building papers."
            }
            action={
              !hasFilters && canCreate ? (
                <ExamDialog
                  mode="create"
                  {...dialogTaxonomy}
                  trigger={
                    <Button variant="brand">
                      Create Exam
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
                  <TableHead className="w-20">SI No</TableHead>
                  <TableHead>Exam Name</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="w-32">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((exam, index) => {
                  const canEdit = canAccessExam(viewer, updateScope, exam);
                  const canDelete = canAccessExam(viewer, deleteScope, exam);
                  const values: ExamDialogValues = {
                    id: exam.id,
                    name: exam.name,
                    description: exam.description,
                    examTypeId: exam.examTypeId,
                    academicYear: exam.academicYear,
                    startDate: dateInputValue(exam.startDate),
                    endDate: dateInputValue(exam.endDate),
                    statusMode:
                      exam.statusOverride && exam.status !== "ARCHIVED"
                        ? exam.status
                        : "AUTO",
                    slots: exam.slots,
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
                            `${exam._count.papers}/${exam._count.slots} papers`,
                            exam.assignee ? `Assigned to ${exam.assignee.name}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadge[exam.derivedStatus]}>
                          {EXAM_STATUS_LABEL[exam.derivedStatus]}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-64">
                        <p className="truncate text-sm text-muted-foreground">
                          {exam.description || "—"}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {dateRange(exam.startDate, exam.endDate)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            asChild
                            variant="ghost"
                            size="icon-sm"
                            title="Open exam"
                          >
                            <Link href={`/exams/${exam.id}`} aria-label="Open exam">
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
                                  title="Edit exam"
                                  aria-label="Edit exam"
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
                                  title="Delete exam"
                                  aria-label="Delete exam"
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
