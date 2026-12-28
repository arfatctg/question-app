import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Award, ClipboardEdit, IdCard, Pencil, Trash2 } from "lucide-react";
import { BACK_LINK_CLASS } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/stat-card";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import {
  canAccessExam,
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
import { getSubscriptionClassScope } from "@/lib/subscription-access";
import { classSubjectPairs } from "@/lib/taxonomy-alias";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { SubjectBrowser, type SubjectCardData } from "./subject-browser";
import { DeleteExamDialog } from "../delete-exam-dialog";
import { ExamDialog, type ExamDialogValues } from "../exam-dialog";

const examStatusBadge = {
  SCHEDULED: "outline",
  RUNNING: "brand",
  COMPLETED: "success",
  ARCHIVED: "muted",
} as const;

const cardClass =
  "group flex flex-col justify-between gap-4 rounded-2xl border border-border/70 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition hover:border-brand/60";

type ExamDetailProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ class?: string | string[] | undefined }>;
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

export default async function ExamDetailPage({
  params,
  searchParams,
}: ExamDetailProps) {
  const tenant = await requireTenant();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  requirePermission(tenant, PERMISSIONS.examView);

  const { id } = await params;
  const { class: classParam } = await searchParams;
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
      countsForResult: true,
      weightage: true,
      separatePass: true,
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
          class: { select: { name: true, level: true } },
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
              totalMarks: true,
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
  const limit = teachingLimit(viewer, tenant.membership?.roleKey ?? null);
  const visibleSlots = limit
    ? exam.slots.filter((slot) => withinTeachingLimit(limit, slot))
    : exam.slots;

  const [classes, subjects, pairs, examTypes, planScope] = await Promise.all([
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
    db.examType.findMany({
      where: { isActive: true },
      orderBy: { order: "asc" },
      select: { id: true, name: true },
    }),
    getSubscriptionClassScope(institutionId),
  ]);

  const taxonomy = limitTaxonomy(limit, classes, subjects, pairs);
  const derivedStatus = deriveExamStatus(exam);

  const slotViews = visibleSlots.map((slot) => {
    const questions = slot.papers.reduce(
      (sum, paper) => sum + paper._count.items,
      0,
    );
    const marks = slot.papers.reduce((sum, paper) => sum + paper.totalMarks, 0);
    const complete = slot.papers.some(
      (paper) => paper.status === "COMPLETE" || paper.status === "FINALIZED",
    );
    return { slot, questions, marks, complete };
  });
  type SlotView = (typeof slotViews)[number];

  const classGroups = new Map<
    string,
    {
      classId: string;
      className: string;
      level: number;
      slots: SlotView[];
      subjectIds: Set<string>;
      paperCount: number;
      completed: number;
      questions: number;
      marks: number;
    }
  >();

  for (const view of slotViews) {
    const { slot } = view;
    let group = classGroups.get(slot.classId);
    if (!group) {
      group = {
        classId: slot.classId,
        className: slot.class.name,
        level: slot.class.level,
        slots: [],
        subjectIds: new Set(),
        paperCount: 0,
        completed: 0,
        questions: 0,
        marks: 0,
      };
      classGroups.set(slot.classId, group);
    }
    group.slots.push(view);
    group.subjectIds.add(slot.subjectId);
    if (slot.papers.length > 0) group.paperCount += 1;
    if (view.complete) group.completed += 1;
    group.questions += view.questions;
    group.marks += view.marks;
  }

  const classCards = Array.from(classGroups.values()).sort(
    (a, b) => a.level - b.level,
  );
  const requestedClassId =
    typeof classParam === "string" ? classParam : null;
  const activeClass = requestedClassId
    ? (classGroups.get(requestedClassId) ?? null)
    : null;

  const paperCount = slotViews.filter(
    (view) => view.slot.papers.length > 0,
  ).length;
  const completedSlots = slotViews.filter((view) => view.complete).length;

  const subjectGroups = new Map<string, SubjectCardData>();
  for (const view of activeClass?.slots ?? []) {
    const { slot } = view;
    let group = subjectGroups.get(slot.subjectId);
    if (!group) {
      group = {
        subjectId: slot.subjectId,
        subjectName: slot.subject.name,
        slots: [],
      };
      subjectGroups.set(slot.subjectId, group);
    }
    group.slots.push({
      id: slot.id,
      paperType: slot.paperType,
      questionCount: view.questions,
      marks: view.marks,
      papers: slot.papers.map((paper) => ({
        id: paper.id,
        title: paper.title,
        setName: paper.setName,
        setNameBn: paper.setNameBn,
        status: paper.status,
        itemCount: paper._count.items,
      })),
    });
  }
  const subjectCards = Array.from(subjectGroups.values());

  const editValues: ExamDialogValues = {
    id: exam.id,
    name: exam.name,
    nameBn: exam.nameBn,
    description: exam.description,
    examTypeId: exam.examTypeId,
    academicYear: exam.academicYear,
    countsForResult: exam.countsForResult,
    weightage: exam.weightage,
    separatePass: exam.separatePass,
    startDate: dateInputValue(exam.startDate),
    endDate: dateInputValue(exam.endDate),
    statusMode:
      exam.statusOverride && exam.status !== "ARCHIVED" ? exam.status : "AUTO",
    slots: visibleSlots.map((slot) => ({
      classId: slot.classId,
      subjectId: slot.subjectId,
      paperType: slot.paperType,
    })),
  };

  return (
    <div className="flex flex-col gap-5">
      {activeClass ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={`/exams/${exam.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-surface"
          >
            <ArrowLeft className="size-3.5" />
            {exam.name}
          </Link>
          <nav className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Link href="/exams" className="hover:text-foreground">
              {t("Exams")}
            </Link>
            <span>/</span>
            <Link
              href={`/exams/${exam.id}`}
              className="hover:text-foreground"
            >
              {exam.name}
            </Link>
            <span>/</span>
            <span className="font-semibold text-brand-800">
              {activeClass.className}
            </span>
          </nav>
        </div>
      ) : (
          <Link href="/exams" className={BACK_LINK_CLASS}>
            <ArrowLeft className="size-3.5" />
            {t("Exams")}
          </Link>
      )}

      <PageHeader
        title={activeClass ? activeClass.className : exam.name}
        description={
          activeClass
            ? [
                exam.name,
                t.plural(activeClass.subjectIds.size, {
                  one: "{count} subject",
                  other: "{count} subjects",
                }),
              ].join(" · ")
            : (exam.description ?? undefined)
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link
                href={
                  activeClass
                    ? `/exams/${exam.id}/admit-cards?classId=${activeClass.classId}`
                    : `/exams/${exam.id}/admit-cards`
                }
              >
                <IdCard />
                {t("Admit cards")}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link
                href={
                  activeClass
                    ? `/exams/${exam.id}/marks?classId=${activeClass.classId}`
                    : `/exams/${exam.id}/marks`
                }
              >
                <ClipboardEdit />
                {t("Enter marks")}
              </Link>
            </Button>
            <Button asChild variant="brand">
              <Link
                href={
                  activeClass
                    ? `/exams/${exam.id}/results?classId=${activeClass.classId}`
                    : `/exams/${exam.id}/results`
                }
              >
                <Award />
                {t("Result cards")}
              </Link>
            </Button>
            {!activeClass && canEdit ? (
              <ExamDialog
                mode="edit"
                exam={editValues}
                classes={taxonomy.classes}
                subjects={taxonomy.subjects}
                pairs={taxonomy.pairs}
                examTypes={examTypes}
                planScope={planScope}
                trigger={
                  <Button variant="outline">
                    {t("Edit exam")}
                    <Pencil />
                  </Button>
                }
              />
            ) : null}
            {!activeClass && canDelete ? (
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
          </div>
        }
      />

      {activeClass ? null : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant={examStatusBadge[derivedStatus]}>
            {t.text(EXAM_STATUS_LABEL[derivedStatus])}
          </Badge>
          {exam.examType ? (
            <Badge variant="outline">{exam.examType.name}</Badge>
          ) : null}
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
      )}

      <div className="hidden gap-4 md:grid md:grid-cols-3">
        <StatCard
          label={t("Paper slots")}
          value={activeClass ? activeClass.slots.length : visibleSlots.length}
        />
        <StatCard
          label={t("Papers started")}
          value={activeClass ? activeClass.paperCount : paperCount}
        />
        <StatCard
          label={t("Slots complete")}
          value={activeClass ? activeClass.completed : completedSlots}
        />
      </div>

      {activeClass ? (
        <SubjectBrowser
          subjects={subjectCards}
          canCreatePaper={canCreatePaper}
        />
      ) : visibleSlots.length === 0 ? (
        <EmptyState
          title={t("No slots yet")}
          description={t(
            "Edit this exam to add classes, subjects and paper types.",
          )}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {classCards.map((group) => {
            return (
              <Link
                key={group.classId}
                href={`/exams/${exam.id}?class=${group.classId}`}
                data-class-id={group.classId}
                className={cardClass}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold transition group-hover:text-brand-800">
                      {group.className}
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t.plural(group.subjectIds.size, {
                        one: "{count} subject",
                        other: "{count} subjects",
                      })}
                    </p>
                  </div>
                  <Badge
                    variant="success"
                    className="shrink-0 px-2.5 py-0 text-[11px]"
                  >
                    {t("{papers}/{slots} papers", {
                      papers: group.paperCount,
                      slots: group.slots.length,
                    })}
                  </Badge>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {group.questions > 0
                      ? t("{count} questions · {marks} marks", {
                          count: group.questions,
                          marks: group.marks,
                        })
                      : t("Not started")}
                  </span>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{t("View subjects")}</span>
                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
