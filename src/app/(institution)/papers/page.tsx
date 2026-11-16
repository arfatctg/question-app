import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarClock,
  Eye,
  FileText,
  Files,
  Search,
  X,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { db } from "@/lib/db";
import { PAPER_STATUS_LABEL, slotTargets } from "@/lib/exam-status";
import { paperScopeWhere, resolvePaperScope } from "@/lib/paper-access";
import {
  hasPaperListFilters,
  paperListWhere,
  parsePaperListFilters,
} from "@/lib/paper-list-filters";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { DeletePaperDialog } from "./delete-paper-dialog";

export const metadata: Metadata = {
  title: "Question Papers",
};

const STATUS_VARIANT = {
  DRAFT: "muted",
  IN_PROGRESS: "brand",
  COMPLETE: "success",
  FINALIZED: "outline",
} as const;

function formatUpdated(value: Date) {
  return value.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

type PaperRow = Awaited<ReturnType<typeof loadPapers>>["papers"][number];

async function loadPapers(filters: ReturnType<typeof parsePaperListFilters>) {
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
        class: { select: { name: true } },
        subject: { select: { name: true } },
        exam: { select: { id: true, name: true } },
        slot: {
          select: { paperType: true, targetCount: true, targetMarks: true },
        },
        _count: { select: { items: true } },
      },
    }),
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true },
    }),
    db.exam.findMany({
      where: { institutionId, deletedAt: null },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      select: { id: true, name: true, academicYear: true },
      take: 200,
    }),
  ]);

  const years = Array.from(
    new Set(
      exams
        .map((exam) => exam.academicYear)
        .filter((year): year is string => Boolean(year)),
    ),
  ).sort((a, b) => b.localeCompare(a));

  return {
    papers,
    classes,
    exams,
    years,
    canDeletePaper: can(tenant, PERMISSIONS.paperDelete),
  };
}

function PaperList({
  papers,
  type,
  filtered,
  canDelete,
}: {
  papers: PaperRow[];
  type: "CQ" | "MCQ";
  filtered: boolean;
  canDelete: boolean;
}) {
  if (papers.length === 0) {
    return (
      <EmptyState
        icon={Files}
        title={filtered ? `No matching ${type} papers` : `No ${type} papers yet`}
        description={
          filtered
            ? "Try a different search term or clear the filters."
            : "Create an exam, open a class-subject slot and start building a paper there."
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link href={filtered ? "/papers" : "/exams"}>
              {filtered ? "Clear filters" : "Go to exams"}
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {papers.map((paper) => {
        const targets = paper.slot ? slotTargets(paper.slot) : null;
        const setLabel = [paper.setName, paper.setNameBn]
          .filter(Boolean)
          .join(" / ");
        return (
          <li key={paper.id}>
            <Card className="p-0">
              <div className="flex flex-wrap items-center gap-3 p-4">
                <Link
                  href={`/papers/${paper.id}/edit`}
                  className="flex min-w-0 flex-1 items-center gap-3"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand">
                    <FileText className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium">
                        {paper.title}
                      </p>
                      {setLabel ? (
                        <Badge variant="outline">{setLabel}</Badge>
                      ) : null}
                      <Badge variant={STATUS_VARIANT[paper.status]}>
                        {PAPER_STATUS_LABEL[paper.status]}
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {paper.class.name} · {paper.subject.name}
                      {paper.exam ? ` · ${paper.exam.name}` : ""}
                    </p>
                  </div>
                </Link>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {paper._count.items}
                    {targets ? ` / ${targets.count}` : ""} questions
                  </span>
                  <span className="tabular-nums">
                    {paper.totalMarks}
                    {targets ? ` / ${targets.marks}` : ""} marks
                  </span>
                  <span className="flex items-center gap-1">
                    <CalendarClock className="size-3.5" />
                    {formatUpdated(paper.updatedAt)}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Button asChild variant="ghost" size="icon-sm">
                    <Link
                      href={`/papers/${paper.id}/preview`}
                      aria-label={`Preview ${paper.title}`}
                      title="Print preview"
                    >
                      <Eye />
                    </Link>
                  </Button>
                  <Button asChild variant="ghost" size="icon-sm">
                    <Link
                      href={`/papers/${paper.id}/edit`}
                      aria-label={`Edit ${paper.title}`}
                    >
                      <ArrowUpRight />
                    </Link>
                  </Button>
                  {canDelete ? (
                    <DeletePaperDialog
                      paperId={paper.id}
                      paperTitle={paper.title}
                    />
                  ) : null}
                </div>
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

export default async function PapersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = parsePaperListFilters(await searchParams);
  const filtered = hasPaperListFilters(filters);
  const { papers, classes, exams, years, canDeletePaper } =
    await loadPapers(filters);

  const cq = papers.filter((paper) => paper.paperType === "CQ");
  const mcq = papers.filter((paper) => paper.paperType === "MCQ");
  const drafts = papers.filter(
    (paper) => paper.status === "DRAFT" || paper.status === "IN_PROGRESS",
  ).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Question Papers"
        description={`${papers.length} paper${papers.length === 1 ? "" : "s"}${
          filtered ? " matching filters" : ""
        } · ${drafts} in progress`}
        actions={
          <Button asChild variant="brand" size="sm">
            <Link href="/exams">Create from exam</Link>
          </Button>
        }
      />

      <form
        method="get"
        className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-white/60 p-3"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="q"
              defaultValue={filters.q}
              placeholder="Search papers by title"
              aria-label="Search papers by title"
              className="pl-11"
            />
          </div>
          <Select name="classId" defaultValue={filters.classId || "all"}>
            <SelectTrigger aria-label="Filter by class">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All classes</SelectItem>
              {classes.map((klass) => (
                <SelectItem key={klass.id} value={klass.id}>
                  {klass.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select name="examId" defaultValue={filters.examId || "all"}>
            <SelectTrigger aria-label="Filter by exam">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All exams</SelectItem>
              {exams.map((exam) => (
                <SelectItem key={exam.id} value={exam.id}>
                  {exam.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select name="status" defaultValue={filters.status}>
            <SelectTrigger aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="DRAFT">Draft</SelectItem>
              <SelectItem value="IN_PROGRESS">In progress</SelectItem>
              <SelectItem value="COMPLETE">Complete</SelectItem>
              <SelectItem value="FINALIZED">Finalised</SelectItem>
            </SelectContent>
          </Select>
          <Select name="year" defaultValue={filters.year || "all"}>
            <SelectTrigger aria-label="Filter by academic year">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All years</SelectItem>
              {years.map((year) => (
                <SelectItem key={year} value={String(year)}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2 lg:col-span-2">
            <Button type="submit" variant="brand">
              Apply filters
            </Button>
            {filtered ? (
              <Button asChild variant="ghost">
                <Link href="/papers">
                  <X />
                  Clear
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </form>

      <Tabs defaultValue="cq" className="flex flex-col gap-4">
        <TabsList className="w-full max-w-xs">
          <TabsTrigger value="cq">CQ · {cq.length}</TabsTrigger>
          <TabsTrigger value="mcq">MCQ · {mcq.length}</TabsTrigger>
        </TabsList>
        <TabsContent value="cq">
          <PaperList
            papers={cq}
            type="CQ"
            filtered={filtered}
            canDelete={canDeletePaper}
          />
        </TabsContent>
        <TabsContent value="mcq">
          <PaperList
            papers={mcq}
            type="MCQ"
            filtered={filtered}
            canDelete={canDeletePaper}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
