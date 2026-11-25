import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Users,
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
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { canAccessExam, resolveExamScope } from "@/lib/exam-access";
import {
  dateInputValue,
  deriveExamStatus,
  EXAM_STATUS_LABEL,
  PAPER_STATUS_LABEL,
  slotProgress,
  slotTargets,
} from "@/lib/exam-status";
import { PERMISSIONS } from "@/lib/permissions";
import { classSubjectPairs } from "@/lib/taxonomy-alias";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { SlotTargetsDialog } from "./slot-targets-dialog";
import { DeleteExamDialog } from "../delete-exam-dialog";
import { ExamDialog, type ExamDialogValues } from "../exam-dialog";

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
  const [exam, t] = await Promise.all([
    db.exam.findFirst({
      where: { id, institutionId: tenant.institution.id, deletedAt: null },
      select: { name: true },
    }),
    getT(),
  ]);
  return { title: exam?.name ?? t("Exam") };
}

export default async function ExamDetailPage({ params }: ExamDetailProps) {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.examView);

  const { id } = await params;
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

  const exam = await db.exam.findFirst({
    where: { id, institutionId, deletedAt: null },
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
            where: { deletedAt: null },
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              title: true,
              setName: true,
              setNameBn: true,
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
  const canManageTeam = can(tenant, PERMISSIONS.staffManage);

  const [teachers, classes, subjects, pairs, examTypes] = await Promise.all([
    db.membership.findMany({
      where: { institutionId, status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: {
        user: { select: { name: true } },
        teachingAssignments: { select: { classId: true, subjectId: true } },
      },
    }),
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

  const teachersByPair = new Map<string, string[]>();
  for (const member of teachers) {
    for (const assignment of member.teachingAssignments) {
      const key = `${assignment.classId}:${assignment.subjectId}`;
      teachersByPair.set(key, [
        ...(teachersByPair.get(key) ?? []),
        member.user.name,
      ]);
    }
  }

  const editValues: ExamDialogValues = {
    id: exam.id,
    name: exam.name,
    nameBn: exam.nameBn,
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
        {t("Exams")}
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
                    {t("Edit exam")}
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
                  <Button variant="ghost" aria-label={t("Delete exam")}>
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
          {t.text(EXAM_STATUS_LABEL[derivedStatus])}
        </Badge>
        {exam.examType ? <Badge variant="outline">{exam.examType.name}</Badge> : null}
        <span>
          {exam.startDate || exam.endDate
            ? [
                exam.startDate
                  ? formatDate(locale, exam.startDate)
                  : t("No start"),
                exam.endDate ? formatDate(locale, exam.endDate) : t("No end"),
              ].join(" – ")
            : t("No dates set")}
        </span>
        {exam.academicYear ? <span>· {exam.academicYear}</span> : null}
        {exam.createdBy ? (
          <span>
            · {t("Created by {name}", { name: exam.createdBy.name })}
          </span>
        ) : null}
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <StatCard label={t("Paper slots")} value={exam.slots.length} />
        <StatCard label={t("Papers started")} value={paperCount} />
        <StatCard label={t("Slots complete")} value={completedSlots} />
      </div>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{t("Subject teachers")}</h2>
            <p className="text-sm text-muted-foreground">
              {t(
                "Teachers see and build the papers for the classes and subjects assigned to them in team settings.",
              )}
            </p>
          </div>
          {canManageTeam ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/team">
                {t("Manage in team settings")}
                <Users />
              </Link>
            </Button>
          ) : null}
        </div>
        {exam.slots.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("No subjects in this exam yet.")}
          </p>
        ) : (
          <ul className="max-h-80 divide-y divide-border/60 overflow-y-auto pr-1 text-sm">
            {exam.slots.map((slot) => {
              const names =
                teachersByPair.get(`${slot.classId}:${slot.subjectId}`) ?? [];
              return (
                <li
                  key={slot.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    {slot.class.name} · {slot.subject.name}
                  </span>
                  <span
                    className={
                      names.length
                        ? "text-foreground"
                        : "text-muted-foreground"
                    }
                  >
                    {names.length ? names.join(", ") : t("No teacher assigned")}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
          <div>
            <h2 className="text-xl font-semibold">{t("Paper blueprint")}</h2>
            <p className="text-sm text-muted-foreground">
              {t(
                "One slot per class and subject. Track how many questions each paper still needs.",
              )}
            </p>
          </div>
          <span className="text-sm text-muted-foreground tabular-nums">
            {t.plural(exam.slots.length, {
              one: "{count} slot",
              other: "{count} slots",
            })}
          </span>
        </div>

        {exam.slots.length === 0 ? (
          <EmptyState
            title={t("No slots yet")}
            description={t(
              "Edit this exam to add classes, subjects and paper types.",
            )}
          />
        ) : (
          <div className="overflow-hidden rounded-[22px] bg-white/60">
            <Table>
              <TableHeader className="bg-surface-alt">
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("Class")}</TableHead>
                  <TableHead>{t("Subject")}</TableHead>
                  <TableHead>{t("Paper")}</TableHead>
                  <TableHead>{t("Target")}</TableHead>
                  <TableHead>{t("Progress")}</TableHead>
                  <TableHead>{t("Paper status")}</TableHead>
                  <TableHead className="w-28 text-right">{t("Action")}</TableHead>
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
                        {t("{count} questions · {marks} marks", {
                          count: targets.count,
                          marks: targets.marks,
                        })}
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
                        {slot.papers.length ? (
                          <div className="flex flex-col gap-1">
                            {slot.papers.map((item) => (
                              <Link
                                key={item.id}
                                href={`/papers/${item.id}/edit`}
                                className="flex items-center gap-2 hover:underline"
                              >
                                <Badge variant={paperStatusBadge[item.status]}>
                                  {t.text(PAPER_STATUS_LABEL[item.status])}
                                </Badge>
                                <span className="max-w-40 truncate text-xs">
                                  {item.setName || item.setNameBn || item.title}
                                </span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {item._count.items}
                                </span>
                              </Link>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {t("Not started")}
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
                                  title={t("Edit targets")}
                                  aria-label={t("Edit targets")}
                                >
                                  <Settings2 />
                                </Button>
                              }
                            />
                          ) : null}
                          {canCreatePaper ? (
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/create?slot=${slot.id}`}>
                                {t("New set")}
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
