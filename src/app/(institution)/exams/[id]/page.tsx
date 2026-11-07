import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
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
  resolveExamScope,
  type ExamViewer,
} from "@/lib/exam-access";
import {
  dateInputValue,
  deriveExamStatus,
  EXAM_STATUS_LABEL,
  PAPER_STATUS_LABEL,
  slotProgress,
  slotTargets,
} from "@/lib/exam-status";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requirePermission, requireTenant } from "@/lib/tenant";
import { AssignExamForm } from "./assign-exam-form";
import { SlotTargetsDialog } from "./slot-targets-dialog";
import { DeleteExamDialog } from "../delete-exam-dialog";
import { ExamDialog, type ExamDialogValues } from "../exam-dialog";

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const examStatusBadge = {
  SCHEDULED: "outline",
  RUNNING: "brand",
  COMPLETED: "success",
  ARCHIVED: "muted",
} as const;

const paperStatusBadge = {
  DRAFT: "muted",
  IN_PROGRESS: "warning",
  COMPLETE: "brand",
  FINALIZED: "success",
} as const;

type ExamDetailProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({
  params,
}: ExamDetailProps): Promise<Metadata> {
  const { id } = await params;
  const tenant = await requireTenant();
  const exam = await db.exam.findFirst({
    where: { id, institutionId: tenant.institution.id, deletedAt: null },
    select: { name: true },
  });
  return { title: exam?.name ?? "Exam" };
}

export default async function ExamDetailPage({ params }: ExamDetailProps) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.examView);

  const { id } = await params;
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

  const exam = await db.exam.findFirst({
    where: { id, institutionId, deletedAt: null },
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
      createdBy: { select: { name: true } },
      slots: {
        orderBy: [
          { class: { level: "asc" } },
          { subject: { name: "asc" } },
          { paperType: "asc" },
        ],
        select: {
          id: true,
          classId: true,
          subjectId: true,
          paperType: true,
          targetCount: true,
          targetMarks: true,
          class: { select: { name: true } },
          subject: { select: { name: true } },
          papers: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              title: true,
              status: true,
              _count: { select: { items: true } },
            },
          },
        },
      },
    },
  });

  if (!exam || !canAccessExam(viewer, viewScope, exam)) notFound();

  const canEdit = canAccessExam(viewer, updateScope, exam);
  const canDelete = canAccessExam(viewer, deleteScope, exam);
  const canCreatePaper = can(tenant, PERMISSIONS.paperCreate);

  const [members, classes, subjects, pairs, examTypes] = await Promise.all([
    canEdit
      ? db.membership.findMany({
          where: { institutionId, status: "ACTIVE" },
          orderBy: { createdAt: "asc" },
          select: {
            user: { select: { id: true, name: true } },
            role: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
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
    db.examType.findMany({
      where: { isActive: true },
      orderBy: { order: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const derivedStatus = deriveExamStatus(exam);
  const paperCount = exam.slots.filter((slot) => slot.papers.length > 0).length;
  const completedSlots = exam.slots.filter((slot) => {
    const selected = slot.papers.reduce(
      (sum, paper) => sum + paper._count.items,
      0,
    );
    return slotProgress(selected, slotTargets(slot).count).complete;
  }).length;

  const editValues: ExamDialogValues = {
    id: exam.id,
    name: exam.name,
    description: exam.description,
    examTypeId: exam.examTypeId,
    academicYear: exam.academicYear,
    startDate: dateInputValue(exam.startDate),
    endDate: dateInputValue(exam.endDate),
    statusMode:
      exam.statusOverride && exam.status !== "ARCHIVED" ? exam.status : "AUTO",
    slots: exam.slots.map((slot) => ({
      classId: slot.classId,
      subjectId: slot.subjectId,
      paperType: slot.paperType,
    })),
  };

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/exams"
        className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Exams
      </Link>

      <PageHeader
        title={exam.name}
        description={exam.description ?? undefined}
        actions={
          <>
            {canEdit ? (
              <ExamDialog
                mode="edit"
                exam={editValues}
                classes={classes}
                subjects={subjects}
                pairs={pairs}
                examTypes={examTypes}
                trigger={
                  <Button variant="outline">
                    Edit exam
                    <Pencil />
                  </Button>
                }
              />
            ) : null}
            {canDelete ? (
              <DeleteExamDialog
                examId={exam.id}
                examName={exam.name}
                redirectTo="/exams"
                trigger={
                  <Button variant="ghost" aria-label="Delete exam">
                    <Trash2 className="text-destructive" />
                  </Button>
                }
              />
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant={examStatusBadge[derivedStatus]}>
          {EXAM_STATUS_LABEL[derivedStatus]}
        </Badge>
        {exam.examType ? <Badge variant="outline">{exam.examType.name}</Badge> : null}
        <span>
          {exam.startDate || exam.endDate
            ? [
                exam.startDate ? dateFormatter.format(exam.startDate) : "No start",
                exam.endDate ? dateFormatter.format(exam.endDate) : "No end",
              ].join(" – ")
            : "No dates set"}
        </span>
        {exam.academicYear ? <span>· {exam.academicYear}</span> : null}
        <span>
          · {exam.assignee ? `Assigned to ${exam.assignee.name}` : "Unassigned"}
        </span>
        {exam.createdBy ? (
          <span>· Created by {exam.createdBy.name}</span>
        ) : null}
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <StatCard label="Paper slots" value={exam.slots.length} />
        <StatCard label="Papers started" value={paperCount} />
        <StatCard label="Slots complete" value={completedSlots} />
      </div>

      {canEdit ? (
        <Card className="p-5">
          <h2 className="text-lg font-semibold">Assigned teacher</h2>
          <p className="mt-1 mb-3 text-sm text-muted-foreground">
            The assignee sees this exam in their own exam list and can work on
            its papers.
          </p>
          <AssignExamForm
            examId={exam.id}
            currentAssigneeId={exam.assigneeId}
            members={members.map((member) => ({
              id: member.user.id,
              name: member.user.name,
              role: member.role?.name ?? null,
            }))}
          />
        </Card>
      ) : null}

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
          <div>
            <h2 className="text-xl font-semibold">Paper blueprint</h2>
            <p className="text-sm text-muted-foreground">
              One slot per class and subject. Track how many questions each
              paper still needs.
            </p>
          </div>
          <span className="text-sm text-muted-foreground tabular-nums">
            {exam.slots.length} slot{exam.slots.length === 1 ? "" : "s"}
          </span>
        </div>

        {exam.slots.length === 0 ? (
          <EmptyState
            title="No slots yet"
            description="Edit this exam to add classes, subjects and paper types."
          />
        ) : (
          <div className="overflow-hidden rounded-[22px] bg-white/60">
            <Table>
              <TableHeader className="bg-surface-alt">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Class</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Paper</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Progress</TableHead>
                  <TableHead>Paper status</TableHead>
                  <TableHead className="w-28 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {exam.slots.map((slot) => {
                  const targets = slotTargets(slot);
                  const selected = slot.papers.reduce(
                    (sum, paper) => sum + paper._count.items,
                    0,
                  );
                  const progress = slotProgress(selected, targets.count);
                  const paper = slot.papers[0];
                  return (
                    <TableRow key={slot.id}>
                      <TableCell className="whitespace-nowrap font-medium">
                        {slot.class.name}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {slot.subject.name}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{slot.paperType}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground tabular-nums">
                        {targets.count} questions · {targets.marks} marks
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-alt">
                            <div
                              className="h-full rounded-full bg-brand"
                              style={{ width: `${progress.percent}%` }}
                            />
                          </div>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {progress.selected}/{progress.target}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {paper ? (
                          <div className="flex flex-col gap-1">
                            <Badge variant={paperStatusBadge[paper.status]}>
                              {PAPER_STATUS_LABEL[paper.status]}
                            </Badge>
                            <span className="max-w-40 truncate text-xs text-muted-foreground">
                              {paper.title}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Not started
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {canEdit ? (
                            <SlotTargetsDialog
                              slotId={slot.id}
                              label={`${slot.class.name} ${slot.subject.name} ${slot.paperType}`}
                              targetCount={targets.count}
                              targetMarks={targets.marks}
                              trigger={
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  title="Edit targets"
                                  aria-label="Edit targets"
                                >
                                  <Settings2 />
                                </Button>
                              }
                            />
                          ) : null}
                          {paper ? (
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/papers/${paper.id}/edit`}>
                                Open
                                <Pencil />
                              </Link>
                            </Button>
                          ) : canCreatePaper ? (
                            <Button asChild size="sm" variant="brand">
                              <Link href={`/create?slot=${slot.id}`}>
                                Create
                                <Plus />
                              </Link>
                            </Button>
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
