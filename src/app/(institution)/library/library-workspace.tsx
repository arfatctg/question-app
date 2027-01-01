"use client";

import * as React from "react";
import {
  ArrowDownUp,
  CheckSquare,
  FileText,
  Filter,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { MathText } from "@/components/ui/math-text";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { BANGLADESH_BOARDS, formatBoardYearBadge } from "@/lib/board-questions";
import { typeLabelFor } from "@/lib/paper-groups";
import { QUESTION_STATUS_META, isCqPayload } from "@/lib/questions";
import { restoreLibraryQuestion } from "@/lib/library-actions";
import {
  buildQuestionTypeFilterOptions,
  parseQuestionTypeFilter,
  questionTypeFilterValue,
} from "@/lib/question-type-filter";
import { useLocale, useT } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import type { MessageKey, Translate } from "@/i18n/translate";
import type {
  LibraryFilters,
  LibraryOrigin,
  LibraryPage,
  LibraryQuestionItem,
} from "@/lib/library-queries";
import type { QuestionDifficulty, QuestionType } from "@prisma/client";
import { AddToPaperDialog } from "@/components/papers/add-to-paper-dialog";
import {
  PrimarySectionWorkspace,
  type PrimaryClass,
} from "@/components/primary/primary-section-workspace";
import type { SectionTypeOption } from "@/lib/group-kinds";
import { LibraryQuestionModal } from "./library-question-modal";

type ClassOption = { id: string; name: string };
type ClassSubjectOption = {
  id: string;
  classId: string;
  subjectId: string;
  subject: { name: string };
};

type ChapterNode = {
  id: string;
  title: string;
  lessons: { id: string; title: string }[];
};

const DIFFICULTIES = [
  { value: "EASY", key: "Easy" },
  { value: "MEDIUM", key: "Medium" },
  { value: "HARD", key: "Hard" },
] satisfies { value: QuestionDifficulty; key: MessageKey }[];

const ORIGINS = [
  { value: "mine", key: "My questions" },
  { value: "forked", key: "Custom copies" },
  { value: "global", key: "Global bank" },
  { value: "board", key: "Board Questions" },
] satisfies { value: LibraryOrigin; key: MessageKey }[];

function buildQuery(filters: LibraryFilters) {
  const params = new URLSearchParams();
  params.set("type", filters.type);
  if (filters.origin !== "mine") params.set("origin", filters.origin);
  if (filters.origin === "board" && filters.boardName) {
    params.set("boardName", filters.boardName);
  }
  if (filters.origin === "board" && filters.boardYear) {
    params.set("boardYear", filters.boardYear);
  }
  if (filters.classId) params.set("classId", filters.classId);
  if (filters.subjectId) params.set("subjectId", filters.subjectId);
  if (filters.lessonId) params.set("lessonId", filters.lessonId);
  const typeValue = questionTypeFilterValue(filters);
  if (typeValue) params.set("questionType", typeValue);
  if (filters.difficulty) params.set("difficulty", filters.difficulty);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.q) params.set("q", filters.q);
  if (filters.trash) params.set("trash", "1");
  return params;
}

function marksLabel(item: LibraryQuestionItem, t: Translate) {
  if (item.marks != null) {
    return `${item.marks} ${t.plural(item.marks, { one: "mark", other: "marks" })}`;
  }
  if (isCqPayload(item.payload)) {
    const sum = item.payload.parts.reduce((acc, part) => acc + part.marks, 0);
    return `${sum} ${t.plural(sum, { one: "mark", other: "marks" })}`;
  }
  return null;
}

export function LibraryWorkspace({
  initial,
  initialFilters,
  classes,
  classSubjects,
  primaryClasses = [],
  sectionTypes = [],
  initialTab = "questions",
  permissions,
}: {
  initial: LibraryPage;
  initialFilters: LibraryFilters;
  classes: ClassOption[];
  classSubjects: ClassSubjectOption[];
  primaryClasses?: PrimaryClass[];
  sectionTypes?: SectionTypeOption[];
  initialTab?: "questions" | "primary";
  permissions: {
    canEdit: boolean;
    canDelete: boolean;
    canCreate: boolean;
    canAddToPaper: boolean;
  };
}) {
  const [tab, setTab] = React.useState<"questions" | "primary">(
    initialTab === "primary" && primaryClasses.length > 0 ? "primary" : "questions",
  );
  const [filters, setFilters] = React.useState<LibraryFilters>(initialFilters);
  const [items, setItems] = React.useState<LibraryQuestionItem[]>(initial.items);
  const [total, setTotal] = React.useState(initial.total);
  const [nextCursor, setNextCursor] = React.useState<string | null>(
    initial.nextCursor,
  );
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [active, setActive] = React.useState<LibraryQuestionItem | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [chapters, setChapters] = React.useState<ChapterNode[]>([]);
  const [sourceTypes, setSourceTypes] = React.useState<string[]>([]);
  const [questionTypes, setQuestionTypes] = React.useState<
    { key: string; label: string; labelBn: string }[]
  >([]);
  const [showFilters, setShowFilters] = React.useState(false);

  const t = useT();
  const locale = useLocale();
  const bengali = locale === "bn";

  const firstRender = React.useRef(true);
  const sentinelRef = React.useRef<HTMLDivElement>(null);

  const classSubjectId = React.useMemo(() => {
    if (!filters.classId || !filters.subjectId) return null;
    return (
      classSubjects.find(
        (link) =>
          link.classId === filters.classId &&
          link.subjectId === filters.subjectId,
      )?.id ?? null
    );
  }, [classSubjects, filters.classId, filters.subjectId]);

  React.useEffect(() => {
    setChapters([]);
    if (!classSubjectId) return;
    let cancelled = false;
    fetch(`/api/taxonomy?classSubjectId=${encodeURIComponent(classSubjectId)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { chapters?: ChapterNode[] } | null) => {
        if (!cancelled && data?.chapters) setChapters(data.chapters);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [classSubjectId]);

  React.useEffect(() => {
    const params = new URLSearchParams();
    params.set("type", filters.type);
    params.set("origin", filters.origin);
    if (filters.classId) params.set("classId", filters.classId);
    if (filters.subjectId) params.set("subjectId", filters.subjectId);
    if (filters.trash) params.set("trash", "1");
    let cancelled = false;
    fetch(`/api/library/source-types?${params}`)
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (
          data: {
            sourceTypes?: string[];
            questionTypes?: { key: string; label: string; labelBn: string }[];
          } | null,
        ) => {
          if (cancelled) return;
          setSourceTypes(data?.sourceTypes ?? []);
          setQuestionTypes(data?.questionTypes ?? []);
        },
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [filters.type, filters.origin, filters.classId, filters.subjectId, filters.trash]);

  const load = React.useCallback(async (next: LibraryFilters) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/library/questions?${buildQuery(next)}`);
      if (!response.ok) throw new Error("Request failed");
      const page = (await response.json()) as LibraryPage;
      setItems(page.items);
      setTotal(page.total);
      setNextCursor(page.nextCursor);
    } catch {
      toast.error(t("Could not load your library. Try again."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  React.useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const timer = window.setTimeout(() => void load(filters), filters.q ? 320 : 0);
    return () => window.clearTimeout(timer);
  }, [filters, load]);

  const loadMore = React.useCallback(async () => {
    if (!nextCursor || loadingMore || loading) return;
    setLoadingMore(true);
    try {
      const params = buildQuery(filters);
      params.set("cursor", nextCursor);
      const response = await fetch(`/api/library/questions?${params}`);
      if (!response.ok) throw new Error("Request failed");
      const page = (await response.json()) as LibraryPage;
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(page.nextCursor);
    } catch {
      toast.error(t("Could not load more questions."));
    } finally {
      setLoadingMore(false);
    }
  }, [filters, nextCursor, loading, loadingMore, t]);

  React.useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !nextCursor) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "320px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore, nextCursor]);

  const subjects = React.useMemo(() => {
    if (!filters.classId) return classSubjects;
    return classSubjects.filter((link) => link.classId === filters.classId);
  }, [classSubjects, filters.classId]);

  const subjectOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const link of subjects) seen.set(link.subjectId, link.subject.name);
    return Array.from(seen, ([value, label]) => ({ value, label }));
  }, [subjects]);

  const lessonOptions = React.useMemo(
    () =>
      chapters.flatMap((chapter) =>
        chapter.lessons.map((lesson) => ({
          value: lesson.id,
          label: lesson.title,
        })),
      ),
    [chapters],
  );

  const typeOptions = React.useMemo(
    () =>
      buildQuestionTypeFilterOptions({
        keys: questionTypes.map((type) => type.key),
        sourceTypes,
        types: questionTypes,
        bengali,
      }),
    [questionTypes, sourceTypes, bengali],
  );

  function patch(update: Partial<LibraryFilters>) {
    setFilters((current) => {
      const next = { ...current, ...update };
      if (update.type || update.trash !== undefined) {
        setSelected(new Set());
      }
      if (update.type) {
        next.questionTypeKey = "";
        next.sourceType = "";
      }
      if (update.trash) next.origin = "mine";
      return next;
    });
  }

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const filterCount = [
    filters.classId,
    filters.subjectId,
    filters.lessonId,
    filters.questionTypeKey || filters.sourceType,
    filters.difficulty,
    filters.from,
    filters.to,
    filters.origin !== "mine" ? filters.origin : "",
    filters.boardName,
    filters.boardYear,
  ].filter(Boolean).length;

  function clearFilters() {
    patch({
      classId: "",
      subjectId: "",
      lessonId: "",
      questionTypeKey: "",
      sourceType: "",
      difficulty: "",
      origin: "mine",
      boardName: "",
      boardYear: "",
      from: "",
      to: "",
      q: "",
    });
  }

  async function handleRestore(item: LibraryQuestionItem) {
    const result = await restoreLibraryQuestion(item.id);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setItems((current) => current.filter((row) => row.id !== item.id));
    setTotal((current) => Math.max(0, current - 1));
    toast.success(t("Question restored to My Library."));
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("My Library")}
        description={t("Search, edit and assemble questions into papers.")}
        actions={
          tab === "questions" ? (
            <Button
              variant={filters.trash ? "brand" : "outline"}
              onClick={() => patch({ trash: !filters.trash })}
            >
              <Trash2 />
              {filters.trash ? t("Exit trash") : t("Trash")}
            </Button>
          ) : null
        }
      />

      {primaryClasses.length > 0 ? (
        <div
          role="tablist"
          aria-label={t("My Library")}
          className="inline-flex h-11 w-fit items-center justify-center rounded-full bg-surface p-1 text-muted-foreground"
        >
          {(["questions", "primary"] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              onClick={() => setTab(entry)}
              className={cn(
                "inline-flex h-full items-center justify-center rounded-full px-5 text-sm font-medium whitespace-nowrap transition-all focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none",
                tab === entry
                  ? "bg-primary text-primary-foreground"
                  : "hover:text-foreground",
              )}
            >
              {entry === "questions" ? t("Questions") : t("Primary")}
            </button>
          ))}
        </div>
      ) : null}

      {tab === "primary" && primaryClasses.length > 0 ? (
        <PrimarySectionWorkspace
          scope="institution"
          classes={primaryClasses}
          sectionTypes={sectionTypes}
          taxonomyApi="/api/taxonomy"
        />
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label={t("Question type")}
              className="inline-flex h-11 items-center justify-center rounded-full bg-surface p-1 text-muted-foreground"
            >
              {(["CQ", "MCQ"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={filters.type === type}
                  onClick={() => patch({ type: type as QuestionType })}
                  className={cn(
                    "inline-flex h-full items-center justify-center rounded-full px-5 text-sm font-medium whitespace-nowrap transition-all focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none",
                    filters.type === type
                      ? "bg-primary text-primary-foreground"
                      : "hover:text-foreground",
                  )}
                >
                  {t(type)}
                </button>
              ))}
            </div>
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filters.q}
                onChange={(event) => patch({ q: event.target.value })}
                placeholder={t("Search question text…")}
                className="pl-10"
                aria-label={t("Search questions")}
              />
              {filters.q ? (
                <button
                  type="button"
                  onClick={() => patch({ q: "" })}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={t("Clear search")}
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </div>
            <Button
              variant="outline"
              className="lg:hidden"
              onClick={() => setShowFilters((value) => !value)}
            >
              <Filter />
              {t("Filters")}
              {filterCount ? (
                <Badge variant="brand" className="ml-1">
                  {filterCount}
                </Badge>
              ) : null}
            </Button>
          </div>

          {selected.size > 0 && !filters.trash ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/20 bg-brand-50/60 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-medium">
                <CheckSquare className="size-4 text-brand" />
                {t("{count} selected", { count: selected.size })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelected(new Set())}
                >
                  {t("Clear")}
                </Button>
                <Button
                  variant="brand"
                  size="sm"
                  onClick={() => setAddOpen(true)}
                  disabled={!permissions.canAddToPaper}
                  title={
                    permissions.canAddToPaper
                      ? undefined
                      : t("You do not have permission to add questions to papers.")
                  }
                >
                  <Plus />
                  {t("Add to paper")}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {filters.trash ? t("Deleted questions") : t("Questions")} ·{" "}
              <span className="font-medium text-foreground tabular-nums">
                {total}
              </span>
            </span>
            {loading ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="size-3.5 animate-spin" />
                {t("Updating")}
              </span>
            ) : null}
          </div>

          {loading && items.length === 0 ? (
            <div className="flex flex-col gap-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-28 w-full rounded-2xl" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={FileText}
              title={filters.trash ? t("Trash is empty") : t("No questions found")}
              description={
                filters.trash
                  ? t("Deleted questions stay here until you restore them.")
                  : t("Adjust the filters, or create questions from a paper builder.")
              }
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((item) => {
                const isSelected = selected.has(item.id);
                const status = QUESTION_STATUS_META[item.status];
                const difficulty = DIFFICULTIES.find(
                  (entry) => entry.value === item.difficulty,
                );
                return (
                  <li key={item.id}>
                    <Card
                      className={cn(
                        "flex cursor-pointer items-start gap-3 p-4 transition hover:border-brand/40",
                        isSelected && "border-brand/50 bg-brand-50/30",
                      )}
                      onClick={() => setActive(item)}
                    >
                      {!filters.trash ? (
                        <span
                          className="pt-1"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelected(item.id)}
                            aria-label={t("Select question")}
                          />
                        </span>
                      ) : null}

                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">
                            {bengali
                              ? typeLabelFor(item, questionTypes).labelBn
                              : typeLabelFor(item, questionTypes).label}
                          </Badge>
                          <Badge variant={status.variant}>
                            {t.text(status.label)}
                          </Badge>
                          {difficulty ? (
                            <Badge variant="muted">{t(difficulty.key)}</Badge>
                          ) : null}
                          {item.isBoardQuestion ? (
                            <Badge variant="success">
                              {formatBoardYearBadge(
                                item.boardName,
                                item.boardYear,
                                bengali,
                                item.source,
                              ) ?? t("Board")}
                            </Badge>
                          ) : item.isGlobal ? (
                            <Badge variant="brand">{t("Global")}</Badge>
                          ) : item.originQuestionId ? (
                            <Badge variant="success">{t("Custom copy")}</Badge>
                          ) : item.source === "Saved from paper" ? (
                            <Badge variant="muted">{t("Saved from paper")}</Badge>
                          ) : null}
                          {item.paperCount > 0 ? (
                            <span className="text-xs text-muted-foreground">
                              {t.plural(item.paperCount, {
                                one: "used in {count} paper",
                                other: "used in {count} papers",
                              })}
                            </span>
                          ) : null}
                        </div>

                        <p className="line-clamp-2 text-sm leading-relaxed text-foreground">
                          {item.excerpt ? (
                            <MathText text={item.excerpt} />
                          ) : (
                            t("Untitled question")
                          )}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            {item.className} · {item.subjectName}
                            {item.lessonTitle ? ` · ${item.lessonTitle}` : ""}
                          </span>
                          {marksLabel(item, t) ? (
                            <span className="tabular-nums">
                              {marksLabel(item, t)}
                            </span>
                          ) : null}
                          <span>
                            {t("Updated {date}", {
                              date: formatDate(locale, item.updatedAt),
                            })}
                          </span>
                          {item.createdByName ? (
                            <span>{t("by {name}", { name: item.createdByName })}</span>
                          ) : null}
                        </div>

                        {item.media.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {item.media.slice(0, 3).map((media, index) =>
                              media.mimeType.startsWith("image/") ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  key={index}
                                  src={media.url}
                                  alt=""
                                  className="size-12 rounded-lg border border-border object-cover"
                                />
                              ) : (
                                <span
                                  key={index}
                                  className="flex h-12 items-center rounded-lg border border-border px-2 text-xs text-muted-foreground"
                                >
                                  {t("Media")}
                                </span>
                              ),
                            )}
                          </div>
                        ) : null}
                      </div>

                      {filters.trash ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleRestore(item);
                          }}
                        >
                          <RotateCcw />
                          {t("Restore")}
                        </Button>
                      ) : null}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}

          <div ref={sentinelRef} className="flex justify-center py-2">
            {loadingMore ? (
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            ) : nextCursor ? (
              <Button variant="ghost" size="sm" onClick={() => void loadMore()}>
                {t("Load more")}
              </Button>
            ) : items.length > 0 ? (
              <span className="text-xs text-muted-foreground">
                {t("End of results")}
              </span>
            ) : null}
          </div>
        </div>

        <aside
          aria-label={t("Library filters")}
          className={cn(
            "flex-col gap-4 lg:flex",
            showFilters ? "flex" : "hidden",
          )}
        >
          <Card className="flex flex-col gap-4 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium">
                <ArrowDownUp className="size-4 text-brand" />
                {t("Filters")}
                {filterCount ? (
                  <Badge variant="brand">{filterCount}</Badge>
                ) : null}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                disabled={!filterCount && !filters.q}
              >
                {t("Reset")}
              </Button>
            </div>

            <FilterSelect
              label={t("Source")}
              value={filters.origin}
              onChange={(value) => {
                const nextOrigin = (value || "mine") as LibraryOrigin;
                patch({
                  origin: nextOrigin,
                  ...(nextOrigin !== "board"
                    ? { boardName: "", boardYear: "" }
                    : {}),
                });
              }}
              options={ORIGINS.map((entry) => ({
                value: entry.value,
                label: t(entry.key),
              }))}
              placeholder={t("My questions")}
              disabled={filters.trash}
            />

            {filters.origin === "board" && !filters.trash ? (
              <>
                <FilterSelect
                  label={t("Board")}
                  value={filters.boardName ?? ""}
                  onChange={(value) => patch({ boardName: value })}
                  options={BANGLADESH_BOARDS.map((b) => ({
                    value: b.value,
                    label: bengali ? b.labelBn : b.label,
                  }))}
                  placeholder={t("All boards")}
                />
                <FilterSelect
                  label={t("Year")}
                  value={filters.boardYear ?? ""}
                  onChange={(value) => patch({ boardYear: value })}
                  options={[2026, 2025, 2024, 2023].map((yr) => ({
                    value: String(yr),
                    label: String(yr),
                  }))}
                  placeholder={t("All years")}
                />
              </>
            ) : null}

            <FilterSelect
              label={t("Class")}
              value={filters.classId}
              onChange={(value) =>
                patch({
                  classId: value,
                  subjectId: "",
                  lessonId: "",
                  questionTypeKey: "",
                  sourceType: "",
                })
              }
              options={classes.map((entry) => ({
                value: entry.id,
                label: entry.name,
              }))}
              placeholder={t("All classes")}
            />

            <FilterSelect
              label={t("Subject")}
              value={filters.subjectId}
              onChange={(value) =>
                patch({
                  subjectId: value,
                  lessonId: "",
                  questionTypeKey: "",
                  sourceType: "",
                })
              }
              options={subjectOptions}
              placeholder={t("All subjects")}
              disabled={subjectOptions.length === 0}
            />

            <FilterSelect
              label={t("Lesson")}
              value={filters.lessonId}
              onChange={(value) => patch({ lessonId: value })}
              options={lessonOptions}
              placeholder={t("All lessons")}
              disabled={!classSubjectId}
            />

            <FilterSelect
              label={t("Question type")}
              value={questionTypeFilterValue(filters)}
              onChange={(value) => {
                const picked = parseQuestionTypeFilter(value);
                patch({
                  questionTypeKey: picked.questionTypeKey,
                  sourceType: picked.sourceType,
                });
              }}
              options={typeOptions}
              placeholder={t("Any type")}
              disabled={typeOptions.length === 0}
            />

            <FilterSelect
              label={t("Difficulty")}
              value={filters.difficulty}
              onChange={(value) =>
                patch({ difficulty: value as QuestionDifficulty | "" })
              }
              options={DIFFICULTIES.map((entry) => ({
                value: entry.value,
                label: t(entry.key),
              }))}
              placeholder={t("Any difficulty")}
            />

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">{t("Added between")}</span>
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={filters.from}
                  max={filters.to || undefined}
                  onChange={(event) => patch({ from: event.target.value })}
                  aria-label={t("From date")}
                  className="h-10 px-3 text-xs"
                />
                <Input
                  type="date"
                  value={filters.to}
                  min={filters.from || undefined}
                  onChange={(event) => patch({ to: event.target.value })}
                  aria-label={t("To date")}
                  className="h-10 px-3 text-xs"
                />
              </div>
            </div>
          </Card>

          {selected.size > 0 && !filters.trash ? (
            <Card className="flex flex-col gap-2 p-4">
              <span className="text-sm font-medium">
                {t("{count} selected", { count: selected.size })}
              </span>
              <p className="text-xs text-muted-foreground">
                {t("Grouped by class, subject and question type before adding.")}
              </p>
              <Button
                variant="brand"
                onClick={() => setAddOpen(true)}
                disabled={!permissions.canAddToPaper}
              >
                <Plus />
                {t("Add to paper")}
              </Button>
            </Card>
          ) : null}
        </aside>
      </div>

      <LibraryQuestionModal
        question={active}
        canEdit={permissions.canEdit}
        canCreate={permissions.canCreate}
        canDelete={permissions.canDelete}
        trash={filters.trash}
        onClose={() => setActive(null)}
        onSaved={(updated) => {
          setItems((current) =>
            current.map((item) => (item.id === updated.id ? updated : item)),
          );
        }}
        onDeleted={(id) => {
          setItems((current) => current.filter((item) => item.id !== id));
          setTotal((current) => Math.max(0, current - 1));
          setSelected((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
          setActive(null);
        }}
      />

      <AddToPaperDialog
        open={addOpen}
        questionIds={Array.from(selected)}
        classId={filters.classId || undefined}
        onClose={() => setAddOpen(false)}
        onDone={() => {
          setAddOpen(false);
          setSelected(new Set());
          void load(filters);
        }}
      />
        </>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder: string;
  disabled?: boolean;
}) {
  const selectedLabel =
    options.find((option) => option.value === value)?.label ?? placeholder;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium">{label}</span>
      <Select
        value={value || "all"}
        onValueChange={(next) => onChange(next === "all" ? "" : next)}
        disabled={disabled}
      >
        <SelectTrigger
          aria-label={label}
          className="h-9 w-full rounded-xl px-3 text-xs"
        >
          <SelectValue placeholder={placeholder}>{selectedLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{placeholder}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
