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
import { QUESTION_STATUS_META, isCqPayload } from "@/lib/questions";
import { restoreLibraryQuestion } from "@/lib/library-actions";
import type {
  LibraryFilters,
  LibraryOrigin,
  LibraryPage,
  LibraryQuestionItem,
} from "@/lib/library-queries";
import type { QuestionDifficulty, QuestionType } from "@prisma/client";
import { AddToPaperDialog } from "./add-to-paper-dialog";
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

const DIFFICULTIES: { value: QuestionDifficulty; label: string }[] = [
  { value: "EASY", label: "Easy" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HARD", label: "Hard" },
];

const ORIGINS: { value: LibraryOrigin; label: string }[] = [
  { value: "mine", label: "My questions" },
  { value: "forked", label: "Custom copies" },
  { value: "global", label: "Global bank" },
];

function buildQuery(filters: LibraryFilters) {
  const params = new URLSearchParams();
  params.set("type", filters.type);
  if (filters.origin !== "mine") params.set("origin", filters.origin);
  if (filters.classId) params.set("classId", filters.classId);
  if (filters.subjectId) params.set("subjectId", filters.subjectId);
  if (filters.lessonId) params.set("lessonId", filters.lessonId);
  if (filters.difficulty) params.set("difficulty", filters.difficulty);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.q) params.set("q", filters.q);
  if (filters.trash) params.set("trash", "1");
  return params;
}

function marksLabel(item: LibraryQuestionItem) {
  if (item.marks != null) {
    return `${item.marks} ${item.marks === 1 ? "mark" : "marks"}`;
  }
  if (isCqPayload(item.payload)) {
    const sum = item.payload.parts.reduce((acc, part) => acc + part.marks, 0);
    return `${sum} ${sum === 1 ? "mark" : "marks"}`;
  }
  return null;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function LibraryWorkspace({
  initial,
  initialFilters,
  classes,
  classSubjects,
  permissions,
}: {
  initial: LibraryPage;
  initialFilters: LibraryFilters;
  classes: ClassOption[];
  classSubjects: ClassSubjectOption[];
  permissions: {
    canEdit: boolean;
    canDelete: boolean;
    canCreate: boolean;
    canAddToPaper: boolean;
  };
}) {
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
  const [showFilters, setShowFilters] = React.useState(false);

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
      toast.error("Could not load your library. Try again.");
    } finally {
      setLoading(false);
    }
  }, []);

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
      toast.error("Could not load more questions.");
    } finally {
      setLoadingMore(false);
    }
  }, [filters, nextCursor, loading, loadingMore]);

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

  function patch(update: Partial<LibraryFilters>) {
    setFilters((current) => {
      const next = { ...current, ...update };
      if (update.type || update.trash !== undefined) {
        setSelected(new Set());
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

  const selectedItems = items.filter((item) => selected.has(item.id));
  const filterCount = [
    filters.classId,
    filters.subjectId,
    filters.lessonId,
    filters.difficulty,
    filters.from,
    filters.to,
    filters.origin !== "mine" ? filters.origin : "",
  ].filter(Boolean).length;

  function clearFilters() {
    patch({
      classId: "",
      subjectId: "",
      lessonId: "",
      difficulty: "",
      origin: "mine",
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
    toast.success("Question restored to My Library.");
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="My Library"
        description="Search, edit and assemble questions into papers."
        actions={
          <Button
            variant={filters.trash ? "brand" : "outline"}
            onClick={() => patch({ trash: !filters.trash })}
          >
            <Trash2 />
            {filters.trash ? "Exit trash" : "Trash"}
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Question type"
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
                  {type}
                </button>
              ))}
            </div>
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filters.q}
                onChange={(event) => patch({ q: event.target.value })}
                placeholder="Search question text…"
                className="pl-10"
                aria-label="Search questions"
              />
              {filters.q ? (
                <button
                  type="button"
                  onClick={() => patch({ q: "" })}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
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
              Filters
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
                {selected.size} selected
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelected(new Set())}
                >
                  Clear
                </Button>
                <Button
                  variant="brand"
                  size="sm"
                  onClick={() => setAddOpen(true)}
                  disabled={!permissions.canAddToPaper}
                  title={
                    permissions.canAddToPaper
                      ? undefined
                      : "You do not have permission to add questions to papers."
                  }
                >
                  <Plus />
                  Add to paper
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {filters.trash ? "Deleted questions" : "Questions"} ·{" "}
              <span className="font-medium text-foreground tabular-nums">
                {total}
              </span>
            </span>
            {loading ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="size-3.5 animate-spin" />
                Updating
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
              title={filters.trash ? "Trash is empty" : "No questions found"}
              description={
                filters.trash
                  ? "Deleted questions stay here until you restore them."
                  : "Adjust the filters, or create questions from a paper builder."
              }
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((item) => {
                const isSelected = selected.has(item.id);
                const status = QUESTION_STATUS_META[item.status];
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
                            aria-label="Select question"
                          />
                        </span>
                      ) : null}

                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">{item.type}</Badge>
                          <Badge variant={status.variant}>{status.label}</Badge>
                          {item.difficulty ? (
                            <Badge variant="muted">
                              {
                                DIFFICULTIES.find(
                                  (entry) => entry.value === item.difficulty,
                                )?.label
                              }
                            </Badge>
                          ) : null}
                          {item.isGlobal ? (
                            <Badge variant="brand">Global</Badge>
                          ) : item.originQuestionId ? (
                            <Badge variant="success">Custom copy</Badge>
                          ) : item.source === "Saved from paper" ? (
                            <Badge variant="muted">Saved from paper</Badge>
                          ) : null}
                          {item.paperCount > 0 ? (
                            <span className="text-xs text-muted-foreground">
                              used in {item.paperCount}{" "}
                              {item.paperCount === 1 ? "paper" : "papers"}
                            </span>
                          ) : null}
                        </div>

                        <p className="line-clamp-2 text-sm leading-relaxed text-foreground">
                          {item.excerpt || "Untitled question"}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            {item.className} · {item.subjectName}
                            {item.lessonTitle ? ` · ${item.lessonTitle}` : ""}
                          </span>
                          {marksLabel(item) ? (
                            <span className="tabular-nums">
                              {marksLabel(item)}
                            </span>
                          ) : null}
                          <span>Updated {formatDate(item.updatedAt)}</span>
                          {item.createdByName ? (
                            <span>by {item.createdByName}</span>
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
                                  Media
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
                          Restore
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
                Load more
              </Button>
            ) : items.length > 0 ? (
              <span className="text-xs text-muted-foreground">
                End of results
              </span>
            ) : null}
          </div>
        </div>

        <aside
          aria-label="Library filters"
          className={cn(
            "flex-col gap-4 lg:flex",
            showFilters ? "flex" : "hidden",
          )}
        >
          <Card className="flex flex-col gap-4 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium">
                <ArrowDownUp className="size-4 text-brand" />
                Filters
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
                Reset
              </Button>
            </div>

            <FilterSelect
              label="Source"
              value={filters.origin}
              onChange={(value) =>
                patch({ origin: (value || "mine") as LibraryOrigin })
              }
              options={ORIGINS}
              placeholder="My questions"
              disabled={filters.trash}
            />

            <FilterSelect
              label="Class"
              value={filters.classId}
              onChange={(value) =>
                patch({ classId: value, subjectId: "", lessonId: "" })
              }
              options={classes.map((entry) => ({
                value: entry.id,
                label: entry.name,
              }))}
              placeholder="All classes"
            />

            <FilterSelect
              label="Subject"
              value={filters.subjectId}
              onChange={(value) => patch({ subjectId: value, lessonId: "" })}
              options={subjectOptions}
              placeholder="All subjects"
              disabled={subjectOptions.length === 0}
            />

            <FilterSelect
              label="Lesson"
              value={filters.lessonId}
              onChange={(value) => patch({ lessonId: value })}
              options={lessonOptions}
              placeholder="All lessons"
              disabled={!classSubjectId}
            />

            <FilterSelect
              label="Difficulty"
              value={filters.difficulty}
              onChange={(value) =>
                patch({ difficulty: value as QuestionDifficulty | "" })
              }
              options={DIFFICULTIES}
              placeholder="Any difficulty"
            />

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">Added between</span>
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={filters.from}
                  max={filters.to || undefined}
                  onChange={(event) => patch({ from: event.target.value })}
                  aria-label="From date"
                  className="h-10 px-3 text-xs"
                />
                <Input
                  type="date"
                  value={filters.to}
                  min={filters.from || undefined}
                  onChange={(event) => patch({ to: event.target.value })}
                  aria-label="To date"
                  className="h-10 px-3 text-xs"
                />
              </div>
            </div>
          </Card>

          {selected.size > 0 && !filters.trash ? (
            <Card className="flex flex-col gap-2 p-4">
              <span className="text-sm font-medium">
                {selected.size} selected
              </span>
              <p className="text-xs text-muted-foreground">
                Grouped by class, subject and question type before adding.
              </p>
              <Button
                variant="brand"
                onClick={() => setAddOpen(true)}
                disabled={!permissions.canAddToPaper}
              >
                <Plus />
                Add to paper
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
        preview={selectedItems}
        classId={filters.classId || undefined}
        onClose={() => setAddOpen(false)}
        onDone={() => {
          setAddOpen(false);
          setSelected(new Set());
          void load(filters);
        }}
      />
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
