import type { Metadata } from "next";
import Link from "next/link";
import type { PaperType } from "@prisma/client";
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
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { Translate } from "@/i18n/translate";
import type { Locale } from "@/i18n/locales";
import { db } from "@/lib/db";
import {
  PAPER_STATUS_LABEL,
  PAPER_TYPE_LABEL,
  slotTargets,
} from "@/lib/exam-status";
import { paperScopeWhere, resolvePaperScope } from "@/lib/paper-access";
import {
  hasPaperListFilters,
  paperListWhere,
  parsePaperListFilters,
} from "@/lib/paper-list-filters";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requirePermission, requireTenant, tenantViewer } from "@/lib/tenant";
import { DeletePaperDialog } from "./delete-paper-dialog";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Question Papers") };
}

const STATUS_VARIANT = {
  DRAFT: "muted",
  IN_PROGRESS: "brand",
  COMPLETE: "success",
  FINALIZED: "outline",
} as const;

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
  t,
  locale,
}: {
  papers: PaperRow[];
  type: PaperType;
  filtered: boolean;
  canDelete: boolean;
  t: Translate;
  locale: Locale;
}) {
  const typeLabel = t.text(PAPER_TYPE_LABEL[type]);

  if (papers.length === 0) {
    return (
      <EmptyState
        icon={Files}
        title={
          filtered
            ? t("No matching {type} papers", { type: typeLabel })
            : t("No {type} papers yet", { type: typeLabel })
        }
        description={
          filtered
            ? t("Try a different search term or clear the filters.")
            : t(
                "Create an exam, open a class-subject slot and start building a paper there.",
              )
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link href={filtered ? "/papers" : "/exams"}>
              {filtered ? t("Clear filters") : t("Go to exams")}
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
                        {t.text(PAPER_STATUS_LABEL[paper.status])}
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
                    {targets ? ` / ${targets.count}` : ""} {t("questions")}
                  </span>
                  <span className="tabular-nums">
                    {paper.totalMarks}
                    {targets ? ` / ${targets.marks}` : ""} {t("marks")}
                  </span>
                  <span className="flex items-center gap-1">
                    <CalendarClock className="size-3.5" />
                    {formatDate(locale, paper.updatedAt)}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Button asChild variant="ghost" size="icon-sm">
                    <Link
                      href={`/papers/${paper.id}/preview`}
                      aria-label={`${t("Preview")} ${paper.title}`}
                      title={t("Print preview")}
                    >
                      <Eye />
                    </Link>
                  </Button>
                  <Button asChild variant="ghost" size="icon-sm">
                    <Link
                      href={`/papers/${paper.id}/edit`}
                      aria-label={`${t("Edit")} ${paper.title}`}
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
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { papers, classes, exams, years, canDeletePaper } =
    await loadPapers(filters);

  const cq = papers.filter((paper) => paper.paperType === "CQ");
  const mcq = papers.filter((paper) => paper.paperType === "MCQ");
  const mixed = papers.filter((paper) => paper.paperType === "MIXED");
  const drafts = papers.filter(
    (paper) => paper.status === "DRAFT" || paper.status === "IN_PROGRESS",
  ).length;

  const papersLabel = t.plural(papers.length, {
    one: "{count} paper",
    other: "{count} papers",
  });

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Question Papers")}
        description={[
          filtered ? `${papersLabel} ${t("matching filters")}` : papersLabel,
          t("{count} in progress", { count: drafts }),
        ].join(" · ")}
        actions={
          <Button asChild variant="brand" size="sm">
            <Link href="/exams">{t("Create from exam")}</Link>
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
              placeholder={t("Search papers by title")}
              aria-label={t("Search papers by title")}
              className="pl-11"
            />
          </div>
          <Select name="classId" defaultValue={filters.classId || "all"}>
            <SelectTrigger aria-label={t("Filter by class")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All classes")}</SelectItem>
              {classes.map((klass) => (
                <SelectItem key={klass.id} value={klass.id}>
                  {klass.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select name="examId" defaultValue={filters.examId || "all"}>
            <SelectTrigger aria-label={t("Filter by exam")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All exams")}</SelectItem>
              {exams.map((exam) => (
                <SelectItem key={exam.id} value={exam.id}>
                  {exam.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select name="status" defaultValue={filters.status}>
            <SelectTrigger aria-label={t("Filter by status")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All statuses")}</SelectItem>
              <SelectItem value="DRAFT">{t("Draft")}</SelectItem>
              <SelectItem value="IN_PROGRESS">{t("In progress")}</SelectItem>
              <SelectItem value="COMPLETE">{t("Complete")}</SelectItem>
              <SelectItem value="FINALIZED">{t("Finalised")}</SelectItem>
            </SelectContent>
          </Select>
          <Select name="year" defaultValue={filters.year || "all"}>
            <SelectTrigger aria-label={t("Filter by academic year")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All years")}</SelectItem>
              {years.map((year) => (
                <SelectItem key={year} value={String(year)}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2 lg:col-span-2">
            <Button type="submit" variant="brand">
              {t("Apply filters")}
            </Button>
            {filtered ? (
              <Button asChild variant="ghost">
                <Link href="/papers">
                  <X />
                  {t("Clear")}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </form>

      <Tabs defaultValue="cq" className="flex flex-col gap-4">
        <TabsList className="w-full max-w-md">
          <TabsTrigger value="cq">{t("CQ")} · {cq.length}</TabsTrigger>
          <TabsTrigger value="mcq">{t("MCQ")} · {mcq.length}</TabsTrigger>
          <TabsTrigger value="mixed">
            {t("Primary")} · {mixed.length}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="cq">
          <PaperList
            papers={cq}
            type="CQ"
            filtered={filtered}
            canDelete={canDeletePaper}
            t={t}
            locale={locale}
          />
        </TabsContent>
        <TabsContent value="mcq">
          <PaperList
            papers={mcq}
            type="MCQ"
            filtered={filtered}
            canDelete={canDeletePaper}
            t={t}
            locale={locale}
          />
        </TabsContent>
        <TabsContent value="mixed">
          <PaperList
            papers={mixed}
            type="MIXED"
            filtered={filtered}
            canDelete={canDeletePaper}
            t={t}
            locale={locale}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
