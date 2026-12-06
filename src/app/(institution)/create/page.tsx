import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, SquarePen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { examScopeWhere, resolveExamScope } from "@/lib/exam-access";
import {
  slotProgress,
  slotTargets,
} from "@/lib/exam-status";
import {
  paperScopeWhere,
  resolvePaperScope,
} from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { NewSetForm } from "./new-set-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Create") };
}

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<{ slot?: string }>;
}) {
  const tenant = await requireTenant();
  const t = await getT();
  requirePermission(tenant, PERMISSIONS.paperView);

  const { slot: slotId } = await searchParams;
  const viewer = tenantViewer(tenant);
  const viewScope = resolveExamScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.examView,
  );

  const slot = slotId
    ? await db.examSlot.findFirst({
        where: {
          id: slotId,
          exam: {
            institutionId: tenant.institution.id,
            deletedAt: null,
            ...examScopeWhere(viewer, viewScope),
          },
        },
        select: {
          id: true,
          paperType: true,
          targetCount: true,
          targetMarks: true,
          class: { select: { id: true, name: true } },
          subject: { select: { name: true } },
          exam: { select: { id: true, name: true } },
          papers: {
            select: { status: true, _count: { select: { items: true } } },
          },
        },
      })
    : null;

  const canCreate = can(tenant, PERMISSIONS.paperCreate);

  if (!slot) {
    const exams = slotId
      ? []
      : await db.exam.findMany({
          where: {
            institutionId: tenant.institution.id,
            deletedAt: null,
            ...examScopeWhere(viewer, viewScope),
          },
          orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
          select: {
            id: true,
            name: true,
            _count: {
              select: { slots: true, papers: { where: { deletedAt: null } } },
            },
          },
        });

    const examRows = exams.map((exam) => ({
      ...exam,
      remaining: exam._count.slots - exam._count.papers,
    }));

    return (
      <div className="flex flex-col gap-5">
        <PageHeader
          title={t("Create")}
          description={t(
            "Pick an exam, then one of its class-subject slots, to build that paper.",
          )}
        />
        {slotId ? (
          <EmptyState
            icon={SquarePen}
            title={t("That paper slot is unavailable")}
            description={t(
              "The slot may belong to another institution, or the exam was removed. Open the exam again and pick a slot.",
            )}
            action={
              <Button asChild variant="brand">
                <Link href="/exams">
                  {t("Go to exams")}
                  <ArrowRight />
                </Link>
              </Button>
            }
          />
        ) : examRows.length === 0 ? (
          <EmptyState
            icon={SquarePen}
            title={t("Start with an exam")}
            description={t(
              "Create an exam and add its class-subject slots — its papers can then be built from here.",
            )}
            action={
              <Button asChild variant="brand">
                <Link href="/exams">
                  {t("Create an exam")}
                  <ArrowRight />
                </Link>
              </Button>
            }
          />
        ) : (
          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
              <div>
                <h2 className="text-3xl font-semibold tracking-tight">
                  {t("Choose an exam")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t(
                    "Every exam splits into class-subject slots. Pick an exam to continue building its papers.",
                  )}
                </p>
              </div>
              <Button asChild variant="outline">
                <Link href="/exams">
                  {t("All exams")}
                  <ArrowRight />
                </Link>
              </Button>
            </div>

            <div className="overflow-hidden rounded-[22px] bg-white/60">
              <Table>
                <TableHeader className="bg-surface-alt">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t("Exam")}</TableHead>
                    <TableHead>{t("Slots")}</TableHead>
                    <TableHead>{t("Papers built")}</TableHead>
                    <TableHead>{t("Remaining")}</TableHead>
                    <TableHead className="w-32 text-right">
                      {t("Action")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {examRows.map((exam) => (
                    <TableRow key={exam.id}>
                      <TableCell className="max-w-64">
                        <Link
                          href={`/exams/${exam.id}`}
                          className="block truncate font-medium text-foreground hover:underline"
                        >
                          {exam.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground tabular-nums">
                        {exam._count.slots}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground tabular-nums">
                        {exam._count.papers}
                      </TableCell>
                      <TableCell>
                        <Badge variant={exam.remaining > 0 ? "brand" : "success"}>
                          {exam.remaining > 0
                            ? t("{count} to build", { count: exam.remaining })
                            : t("Complete")}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button asChild size="sm" variant="brand">
                            <Link href={`/exams/${exam.id}`}>
                              {t("Open slots")}
                              <ArrowRight />
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </div>
    );
  }

  const targets = slotTargets(slot);
  const selected = slot.papers.reduce(
    (sum, paper) => sum + paper._count.items,
    0,
  );
  const progress = slotProgress(selected, targets.count);
  const paperViewScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperView,
  );
  const sets = await db.paper.findMany({
    where: {
      institutionId: tenant.institution.id,
      slotId: slot.id,
      deletedAt: null,
      ...paperScopeWhere(viewer, paperViewScope),
    },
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
  });
  return (
    <div className="flex flex-col gap-5">
      <Link
        href={`/exams/${slot.exam.id}?class=${slot.class.id}`}
        className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {slot.exam.name}
      </Link>

      <PageHeader
        title={`${slot.class.name} · ${slot.subject.name}`}
        description={t(
          "Build the paper for this exam slot from your institution's question library.",
        )}
      />

      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="outline">{slot.paperType}</Badge>
          <span className="text-muted-foreground">
            {t("Target {count} questions · {marks} marks", {
              count: targets.count,
              marks: targets.marks,
            })}
          </span>
          <span className="text-muted-foreground tabular-nums">
            ·{" "}
            {t("{selected}/{target} added", {
              selected: progress.selected,
              target: progress.target,
            })}
          </span>
        </div>
        <div className="mt-3 h-2 w-full max-w-md overflow-hidden rounded-full bg-surface-alt">
          <div
            className="h-full rounded-full bg-brand"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h2 className="text-lg font-semibold">{t("Question sets")}</h2>
            <p className="text-xs text-muted-foreground">
              {t(
                "One exam slot can have several sets — Set A, Set B and so on — each built separately.",
              )}
            </p>
          </div>
          <span className="text-sm text-muted-foreground tabular-nums">
            {t.plural(sets.length, {
              one: "{count} set",
              other: "{count} sets",
            })}
          </span>
        </div>

        {sets.length === 0 ? (
          <p className="px-1 pb-2 text-sm text-muted-foreground">
            {t("No set yet. Create the first one below.")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {sets.map((set) => (
              <li
                key={set.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <span className="truncate">
                      {set.setNameBn || set.setName || set.title}
                    </span>
                    <Badge
                      variant={
                        set.status === "FINALIZED"
                          ? "success"
                          : set.status === "IN_PROGRESS"
                            ? "warning"
                            : "muted"
                      }
                    >
                      {set.status === "FINALIZED"
                        ? t("Finalised")
                        : set.status === "IN_PROGRESS"
                          ? t("In progress")
                          : t("Draft")}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t("{questions} questions · {marks} marks", {
                      questions: set._count.items,
                      marks: set.totalMarks,
                    })}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/papers/${set.id}/edit`}>
                    {t("Open")}
                    <ArrowRight />
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-5">
        {canCreate ? (
          <>
            <div className="mb-3 px-1">
              <h2 className="text-lg font-semibold">{t("New question set")}</h2>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Name the set, then add questions and finalise it like any other paper.",
                )}
              </p>
            </div>
            <NewSetForm slotId={slot.id} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("You do not have permission to create papers for this exam.")}
          </p>
        )}
      </Card>
    </div>
  );
}
