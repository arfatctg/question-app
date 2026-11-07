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
import { db } from "@/lib/db";
import {
  examScopeWhere,
  resolveExamScope,
  type ExamViewer,
} from "@/lib/exam-access";
import {
  slotProgress,
  slotTargets,
} from "@/lib/exam-status";
import {
  paperScopeWhere,
  resolvePaperScope,
} from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requirePermission, requireTenant } from "@/lib/tenant";
import { StartPaperButton } from "./start-paper-button";

export const metadata: Metadata = {
  title: "Create",
};

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<{ slot?: string }>;
}) {
  const tenant = await requireTenant();
  requirePermission(tenant, PERMISSIONS.paperView);

  const { slot: slotId } = await searchParams;
  const viewer: ExamViewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };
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
          class: { select: { name: true } },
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
          title="Create"
          description="Pick an exam, then one of its class-subject slots, to build that paper."
        />
        {slotId ? (
          <EmptyState
            icon={SquarePen}
            title="That paper slot is unavailable"
            description="The slot may belong to another institution, or the exam was removed. Open the exam again and pick a slot."
            action={
              <Button asChild variant="brand">
                <Link href="/exams">
                  Go to exams
                  <ArrowRight />
                </Link>
              </Button>
            }
          />
        ) : examRows.length === 0 ? (
          <EmptyState
            icon={SquarePen}
            title="Start with an exam"
            description="Create an exam and add its class-subject slots — its papers can then be built from here."
            action={
              <Button asChild variant="brand">
                <Link href="/exams">
                  Create an exam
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
                  Choose an exam
                </h2>
                <p className="text-sm text-muted-foreground">
                  Every exam splits into class-subject slots. Pick an exam to
                  continue building its papers.
                </p>
              </div>
              <Button asChild variant="outline">
                <Link href="/exams">
                  All exams
                  <ArrowRight />
                </Link>
              </Button>
            </div>

            <div className="overflow-hidden rounded-[22px] bg-white/60">
              <Table>
                <TableHeader className="bg-surface-alt">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Exam</TableHead>
                    <TableHead>Slots</TableHead>
                    <TableHead>Papers built</TableHead>
                    <TableHead>Remaining</TableHead>
                    <TableHead className="w-32 text-right">Action</TableHead>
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
                            ? `${exam.remaining} to build`
                            : "Complete"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button asChild size="sm" variant="brand">
                            <Link href={`/exams/${exam.id}`}>
                              Open slots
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
  const existingPaper = await db.paper.findFirst({
    where: {
      institutionId: tenant.institution.id,
      slotId: slot.id,
      deletedAt: null,
      ...paperScopeWhere(viewer, paperViewScope),
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return (
    <div className="flex flex-col gap-5">
      <Link
        href={`/exams/${slot.exam.id}`}
        className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {slot.exam.name}
      </Link>

      <PageHeader
        title={`${slot.class.name} · ${slot.subject.name}`}
        description="Build the paper for this exam slot from your institution's question library."
      />

      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="outline">{slot.paperType}</Badge>
          <span className="text-muted-foreground">
            Target {targets.count} questions · {targets.marks} marks
          </span>
          <span className="text-muted-foreground tabular-nums">
            · {progress.selected}/{progress.target} added
          </span>
        </div>
        <div className="mt-3 h-2 w-full max-w-md overflow-hidden rounded-full bg-surface-alt">
          <div
            className="h-full rounded-full bg-brand"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      </Card>

      <Card className="flex flex-col items-center gap-3 p-8 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-brand/10 text-brand">
          <SquarePen className="size-5" />
        </span>
        <div className="space-y-1">
          <p className="text-sm font-medium">
            {existingPaper
              ? "This slot already has a paper"
              : "Build the paper for this slot"}
          </p>
          <p className="mx-auto max-w-sm text-xs text-muted-foreground">
            {existingPaper
              ? "Open it to add questions, reorder them, and finalise when it is ready."
              : "Search your question bank, add questions with marks, then finalise to lock a printable version."}
          </p>
        </div>
        {existingPaper ? (
          <Button asChild variant="brand">
            <Link href={`/papers/${existingPaper.id}/edit`}>
              Open paper builder
            </Link>
          </Button>
        ) : canCreate ? (
          <StartPaperButton slotId={slot.id} />
        ) : (
          <p className="text-xs text-muted-foreground">
            You do not have permission to create papers for this exam.
          </p>
        )}
      </Card>
    </div>
  );
}
