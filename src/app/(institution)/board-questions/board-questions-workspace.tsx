"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpenCheck,
  CheckSquare,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AddToPaperDialog } from "@/components/papers/add-to-paper-dialog";
import { QuestionBody } from "@/components/questions/question-body";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { useLocale, useT } from "@/i18n/client";
import { createPaperFromBoardSet } from "@/lib/board-question-actions";
import type {
  BoardFacetsResult,
  BoardPaperSetItem,
  BoardPapersPageResult,
  BoardQuestionFilters,
  BoardQuestionItem,
  BoardQuestionsPageResult,
} from "@/lib/board-question-queries";
import {
  BANGLADESH_BOARDS,
  boardDisplayName,
  formatBoardYearBadge,
} from "@/lib/board-questions";
import { typeLabelFor, type PaperGroupTypeLabel } from "@/lib/paper-groups";
import {
  isClassInPlanScope,
  isSubjectPairInPlanScope,
  type PlanClassScope,
} from "@/lib/plan-pricing";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import { cn } from "@/lib/utils";

type ChapterOption = { id: string; title: string; titleBn: string | null };

function pickLabel(
  bengali: boolean,
  en: string,
  bn: string | null | undefined,
): string {
  return bengali && bn?.trim() ? bn.trim() : en;
}

function buildParams(
  filters: BoardQuestionFilters,
  mode: "questions" | "papers" | "test_papers",
  cursor?: string | null,
  offset?: number,
) {
  const params = new URLSearchParams();
  params.set("mode", mode);
  if (filters.classId) params.set("classId", filters.classId);
  if (filters.subjectId) params.set("subjectId", filters.subjectId);
  if (filters.chapterId) params.set("chapterId", filters.chapterId);
  if (filters.boardName) params.set("boardName", filters.boardName);
  if (filters.boardYear) params.set("boardYear", filters.boardYear);
  if (filters.type) params.set("type", filters.type);
  if (filters.sourceScope && filters.sourceScope !== "all") {
    params.set("sourceScope", filters.sourceScope);
  }
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (cursor) params.set("cursor", cursor);
  if (typeof offset === "number" && offset > 0) params.set("offset", String(offset));
  return params;
}

export function BoardQuestionsWorkspace({
  facets,
  planScope,
  initialTab,
  initialFilters,
  initialPapers,
  initialTestPapers,
  initialQuestions,
  sectionTypes,
  canAddToPaper,
  canCreatePaper,
}: {
  facets: BoardFacetsResult;
  planScope: PlanClassScope;
  initialTab: "papers" | "test_papers" | "questions";
  initialFilters: BoardQuestionFilters;
  initialPapers: BoardPapersPageResult;
  initialTestPapers: BoardPapersPageResult;
  initialQuestions: BoardQuestionsPageResult;
  sectionTypes: readonly PaperGroupTypeLabel[];
  canAddToPaper: boolean;
  canCreatePaper: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const bengali = locale === "bn";
  const router = useRouter();

  const fmtNum = React.useCallback(
    (n: number) => {
      const formatted = n.toLocaleString("en-US");
      return bengali ? toBengaliDigits(formatted) : formatted;
    },
    [bengali],
  );

  const [tab, setTab] = React.useState<"papers" | "test_papers" | "questions">(initialTab);
  const [filters, setFilters] =
    React.useState<BoardQuestionFilters>(initialFilters);
  const [papers, setPapers] = React.useState<BoardPaperSetItem[]>(initialPapers.items);
  const [papersTotal, setPapersTotal] = React.useState<number>(initialPapers.total);
  const [papersHasMore, setPapersHasMore] = React.useState<boolean>(initialPapers.hasMore);
  const [testPapers, setTestPapers] = React.useState<BoardPaperSetItem[]>(initialTestPapers.items);
  const [testPapersTotal, setTestPapersTotal] = React.useState<number>(initialTestPapers.total);
  const [testPapersHasMore, setTestPapersHasMore] = React.useState<boolean>(initialTestPapers.hasMore);
  const [questions, setQuestions] = React.useState<BoardQuestionItem[]>(
    initialQuestions.items,
  );
  const [totalQuestions, setTotalQuestions] = React.useState<number>(
    initialQuestions.total,
  );
  const [nextCursor, setNextCursor] = React.useState<string | null>(
    initialQuestions.nextCursor,
  );
  const [chapters, setChapters] = React.useState<ChapterOption[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [showAnswers, setShowAnswers] = React.useState(true);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [addOpen, setAddOpen] = React.useState(false);
  const [creatingKey, setCreatingKey] = React.useState<string | null>(null);

  const firstRender = React.useRef(true);
  const reqIdRef = React.useRef(0);

  // Cascading facet tuples scoped by active tab / sourceScope -> class -> subject -> board -> year
  const activeTuples = React.useMemo(() => {
    const scope =
      tab === "papers"
        ? "board"
        : tab === "test_papers"
          ? "test"
          : filters.sourceScope;
    if (scope === "board") return facets.tuples.filter((tp) => tp.kind === "board");
    if (scope === "test") return facets.tuples.filter((tp) => tp.kind === "test");
    return facets.tuples;
  }, [facets.tuples, tab, filters.sourceScope]);

  const classOwnerById = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const c of facets.classes) m.set(c.id, c.curriculumClassId ?? c.id);
    return m;
  }, [facets.classes]);

  const selectedOwnerId = filters.classId
    ? classOwnerById.get(filters.classId) ?? filters.classId
    : "";

  const classOptions = React.useMemo(() => {
    const activeIds = new Set(activeTuples.map((tp) => tp.classId));
    return facets.classes.filter((c) => {
      const owner = c.curriculumClassId ?? c.id;
      return activeIds.has(c.id) || activeIds.has(owner);
    });
  }, [facets.classes, activeTuples]);

  const subjectOptions = React.useMemo(() => {
    const tuplesForClass = selectedOwnerId
      ? activeTuples.filter(
          (tp) => tp.classId === filters.classId || tp.classId === selectedOwnerId,
        )
      : activeTuples;
    const validSubjectIds = new Set(tuplesForClass.map((tp) => tp.subjectId));
    const links = filters.classId
      ? facets.classSubjects.filter((s) => s.classId === filters.classId)
      : facets.classSubjects;
    const seen = new Map<string, { id: string; name: string; nameBn: string | null }>();
    for (const s of links) {
      if (!validSubjectIds.has(s.subjectId)) continue;
      if (!seen.has(s.subjectId)) {
        seen.set(s.subjectId, {
          id: s.subjectId,
          name: s.subjectName,
          nameBn: s.subjectNameBn,
        });
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [facets.classSubjects, activeTuples, filters.classId, selectedOwnerId]);

  const boardOptions = React.useMemo(() => {
    const tuplesForSubj = activeTuples.filter((tp) => {
      if (selectedOwnerId && tp.classId !== filters.classId && tp.classId !== selectedOwnerId) {
        return false;
      }
      if (filters.subjectId && tp.subjectId !== filters.subjectId) return false;
      return Boolean(tp.boardName);
    });
    const names = Array.from(
      new Set(tuplesForSubj.map((tp) => tp.boardName).filter((v): v is string => Boolean(v))),
    ).sort((a, b) => a.localeCompare(b));
    if (names.length === 0 && tab === "papers" && !filters.classId && !filters.subjectId) {
      return BANGLADESH_BOARDS;
    }
    return names.map((b) => ({
      value: b,
      label: b,
      labelBn: tab === "test_papers" ? b : boardDisplayName(b, true),
    }));
  }, [activeTuples, filters.classId, filters.subjectId, selectedOwnerId, tab]);

  const yearOptions = React.useMemo(() => {
    const tuplesForBoard = activeTuples.filter((tp) => {
      if (selectedOwnerId && tp.classId !== filters.classId && tp.classId !== selectedOwnerId) {
        return false;
      }
      if (filters.subjectId && tp.subjectId !== filters.subjectId) return false;
      if (filters.boardName && tp.boardName !== filters.boardName) return false;
      return typeof tp.boardYear === "number";
    });
    return Array.from(
      new Set(tuplesForBoard.map((tp) => tp.boardYear).filter((v): v is number => typeof v === "number")),
    ).sort((a, b) => b - a);
  }, [activeTuples, filters.classId, filters.subjectId, filters.boardName, selectedOwnerId]);

  const typeOptions = React.useMemo(() => {
    const parsedYear = filters.boardYear ? Number.parseInt(filters.boardYear, 10) : null;
    const tuplesForYear = activeTuples.filter((tp) => {
      if (selectedOwnerId && tp.classId !== filters.classId && tp.classId !== selectedOwnerId) {
        return false;
      }
      if (filters.subjectId && tp.subjectId !== filters.subjectId) return false;
      if (filters.boardName && tp.boardName !== filters.boardName) return false;
      if (parsedYear && tp.boardYear !== parsedYear) return false;
      return true;
    });
    return Array.from(new Set(tuplesForYear.map((tp) => tp.type))).sort();
  }, [activeTuples, filters.classId, filters.subjectId, filters.boardName, filters.boardYear, selectedOwnerId]);

  React.useEffect(() => {
    setChapters([]);
    if (!filters.classId || !filters.subjectId) return;
    let cancelled = false;
    const params = new URLSearchParams({
      mode: "chapters",
      classId: filters.classId,
      subjectId: filters.subjectId,
    });
    fetch(`/api/board-questions?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { chapters?: ChapterOption[] } | null) => {
        if (!cancelled && data?.chapters) setChapters(data.chapters);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [filters.classId, filters.subjectId]);

  const loadData = React.useCallback(
    async (
      nextFilters: BoardQuestionFilters,
      activeTab: "papers" | "test_papers" | "questions",
    ) => {
      const id = ++reqIdRef.current;
      setLoading(true);
      try {
        if (activeTab === "papers" || activeTab === "test_papers") {
          const res = await fetch(
            `/api/board-questions?${buildParams(nextFilters, activeTab).toString()}`,
            { cache: "no-store" },
          );
          if (!res.ok) throw new Error("Failed");
          const data = (await res.json()) as BoardPapersPageResult;
          if (reqIdRef.current !== id) return;
          if (activeTab === "papers") {
            setPapers(data.items ?? []);
            setPapersTotal(data.total ?? 0);
            setPapersHasMore(Boolean(data.hasMore));
          } else {
            setTestPapers(data.items ?? []);
            setTestPapersTotal(data.total ?? 0);
            setTestPapersHasMore(Boolean(data.hasMore));
          }
        } else {
          const res = await fetch(
            `/api/board-questions?${buildParams(nextFilters, "questions").toString()}`,
            { cache: "no-store" },
          );
          if (!res.ok) throw new Error("Failed");
          const data = (await res.json()) as BoardQuestionsPageResult;
          if (reqIdRef.current !== id) return;
          setQuestions(data.items ?? []);
          setTotalQuestions(data.total ?? 0);
          setNextCursor(data.nextCursor ?? null);
        }
      } catch {
        if (reqIdRef.current === id) {
          toast.error(t("Could not load board questions. Try again."));
        }
      } finally {
        if (reqIdRef.current === id) setLoading(false);
      }
    },
    [t],
  );

  React.useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const timer = window.setTimeout(
      () => void loadData(filters, tab),
      filters.q ? 280 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [filters, tab, loadData]);

  const loadMorePapers = React.useCallback(async () => {
    if (tab !== "papers" && tab !== "test_papers") return;
    const currentItems = tab === "papers" ? papers : testPapers;
    const hasMore = tab === "papers" ? papersHasMore : testPapersHasMore;
    if (!hasMore || loading || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/board-questions?${buildParams(filters, tab, null, currentItems.length).toString()}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as BoardPapersPageResult;
      const append = (prev: BoardPaperSetItem[]) => {
        const seen = new Set(prev.map((p) => p.key));
        return [...prev, ...(data.items ?? []).filter((p) => !seen.has(p.key))];
      };
      if (tab === "papers") {
        setPapers(append);
        setPapersTotal(data.total ?? 0);
        setPapersHasMore(Boolean(data.hasMore));
      } else {
        setTestPapers(append);
        setTestPapersTotal(data.total ?? 0);
        setTestPapersHasMore(Boolean(data.hasMore));
      }
    } catch {
      toast.error(t("Could not load more papers."));
    } finally {
      setLoadingMore(false);
    }
  }, [filters, loading, loadingMore, papers, papersHasMore, tab, testPapers, testPapersHasMore, t]);

  const loadMore = React.useCallback(async () => {
    if (!nextCursor || loading || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/board-questions?${buildParams(filters, "questions", nextCursor).toString()}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as BoardQuestionsPageResult;
      setQuestions((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...(data.items ?? []).filter((item) => !seen.has(item.id))];
      });
      setNextCursor(data.nextCursor ?? null);
    } catch {
      toast.error(t("Could not load more questions."));
    } finally {
      setLoadingMore(false);
    }
  }, [filters, loading, loadingMore, nextCursor, t]);

  function patch(update: Partial<BoardQuestionFilters>) {
    setFilters((current) => ({ ...current, ...update }));
    if (update.classId !== undefined || update.subjectId !== undefined || update.type !== undefined) {
      setSelected(new Set());
    }
  }

  function resetFilters() {
    setFilters({
      classId: "",
      subjectId: "",
      chapterId: "",
      boardName: "",
      boardYear: "",
      type: "",
      sourceScope: "all",
      q: "",
    });
    setSelected(new Set());
  }

  function openPaperQuestions(paper: BoardPaperSetItem) {
    setFilters({
      classId: paper.classId,
      subjectId: paper.subjectId,
      chapterId: "",
      boardName: paper.kind === "test" ? paper.sourceName ?? paper.boardName : paper.boardName,
      boardYear: paper.boardYear ? String(paper.boardYear) : "",
      type: "",
      sourceScope: paper.kind === "test" ? "test" : "board",
      q: "",
    });
    setSelected(new Set());
    setTab("questions");
  }

  async function handleCloneBoardPaper(paper: BoardPaperSetItem) {
    if (!canCreatePaper || creatingKey) return;
    setCreatingKey(paper.key);
    try {
      const res = await createPaperFromBoardSet({
        classId: paper.classId,
        subjectId: paper.subjectId,
        boardName: paper.kind === "board" ? paper.boardName : undefined,
        boardYear: paper.boardYear,
        sourceName: paper.kind === "test" ? paper.sourceName ?? paper.boardName : undefined,
        kind: paper.kind,
        typeFilter: filters.type,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(t("Paper created from board set."));
      router.push(`/papers/${res.paperId}/edit`);
    } catch {
      toast.error(t("Could not create paper from board set."));
    } finally {
      setCreatingKey(null);
    }
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const classById = React.useMemo(
    () => new Map(facets.classes.map((c) => [c.id, c])),
    [facets.classes],
  );

  const isClassAllowed = React.useCallback(
    (classId: string) => {
      const cls = classById.get(classId);
      if (!cls) return false;
      return isClassInPlanScope(planScope, cls);
    },
    [classById, planScope],
  );

  const isPairAllowed = React.useCallback(
    (classId: string, subjectId: string, classLevel?: number) => {
      const cls = classById.get(classId) ?? (classLevel != null ? { id: classId, level: classLevel } : null);
      if (!cls) return false;
      return isSubjectPairInPlanScope(planScope, cls, subjectId);
    },
    [classById, planScope],
  );

  const hasLockedClasses = React.useMemo(
    () => planScope.noActivePlan || classOptions.some((c) => !isClassInPlanScope(planScope, c)),
    [planScope, classOptions],
  );

  function selectAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const q of questions) {
        if (isPairAllowed(q.classId, q.subjectId)) next.add(q.id);
      }
      return next;
    });
  }

  const hasActiveFilter = Boolean(
    filters.classId ||
      filters.subjectId ||
      filters.chapterId ||
      filters.boardName ||
      filters.boardYear ||
      filters.type ||
      filters.q.trim(),
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Branded Hero Header */}
      <div
        className="rounded-2xl p-5 text-[var(--brand-foreground)] shadow-sm sm:p-6"
        style={{
          background:
            "linear-gradient(120deg, var(--brand-800) 0%, var(--brand) 60%, var(--brand-600) 100%)",
        }}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <GraduationCap className="size-6 shrink-0" />
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {t("Board Questions")}
              </h1>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-white/85">
              {t(
                "Browse past SSC & HSC board exam questions by board, year, and chapter — or clone a full board set into an editable paper.",
              )}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-sm">
              <div className="text-lg font-bold leading-tight tabular-nums">
                {fmtNum(facets.totalQuestions)}
              </div>
              <div className="text-[11px] text-white/80">{t("Questions")}</div>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-sm">
              <div className="text-lg font-bold leading-tight tabular-nums">
                {fmtNum(facets.totalPapers)}
              </div>
              <div className="text-[11px] text-white/80">
                {t("Board Papers")}
              </div>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-sm">
              <div className="text-lg font-bold leading-tight tabular-nums">
                {fmtNum(facets.boards.length)}
              </div>
              <div className="text-[11px] text-white/80">{t("Board")}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Mode Switcher + Filter Toolbar */}
      <Card className="flex flex-col gap-3.5 rounded-2xl border border-border/80 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label={t("Board Questions")}
            className="inline-flex h-10 items-center rounded-full bg-surface p-1 text-muted-foreground"
          >
            {(
              [
                { key: "papers", label: t("Board Papers"), icon: Layers },
                { key: "test_papers", label: t("Test Papers"), icon: FileText },
                {
                  key: "questions",
                  label: t("Browse Questions"),
                  icon: BookOpenCheck,
                },
              ] as const
            ).map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === entry.key}
                  onClick={() => {
                    setTab(entry.key);
                    setFilters((curr) => ({
                      ...curr,
                      boardName: "",
                      boardYear: "",
                      type: "",
                    }));
                  }}
                  className={cn(
                    "inline-flex h-full items-center gap-1.5 rounded-full px-4 text-xs font-semibold whitespace-nowrap transition sm:text-sm",
                    tab === entry.key
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                  {entry.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === "questions" ? (
              <>
                <select
                  aria-label={t("Question source")}
                  value={filters.sourceScope}
                  onChange={(e) =>
                    patch({
                      sourceScope: e.target.value as "all" | "board" | "test",
                      boardName: "",
                    })
                  }
                  className="h-9 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground"
                >
                  <option value="all">{t("Board & Test Papers")}</option>
                  <option value="board">{t("Board Questions Only")}</option>
                  <option value="test">{t("Test Papers Only")}</option>
                </select>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAnswers((v) => !v)}
                >
                  {showAnswers ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  {showAnswers ? t("Hide answers") : t("Show answers")}
                </Button>
              </>
            ) : null}
            {hasActiveFilter ? (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw className="size-3.5" />
                {t("Reset")}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <select
            aria-label={t("Filter by class")}
            value={filters.classId}
            onChange={(e) =>
              patch({
                classId: e.target.value,
                subjectId: "",
                boardName: "",
                boardYear: "",
                type: "",
                chapterId: "",
              })
            }
            className="h-10 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground"
          >
            <option value="">{t("All classes")}</option>
            {classOptions.map((c) => {
              const allowed = isClassInPlanScope(planScope, c);
              return (
                <option key={c.id} value={c.id} disabled={!allowed}>
                  {allowed ? "" : "🔒 "}
                  {pickLabel(bengali, c.name, c.nameBn)}
                </option>
              );
            })}
          </select>

          <select
            aria-label={t("Filter by subject")}
            value={filters.subjectId}
            onChange={(e) =>
              patch({
                subjectId: e.target.value,
                boardName: "",
                boardYear: "",
                type: "",
                chapterId: "",
              })
            }
            className="h-10 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground"
            disabled={subjectOptions.length === 0}
          >
            <option value="">{t("All subjects")}</option>
            {subjectOptions.map((s) => {
              const allowed = filters.classId
                ? isPairAllowed(filters.classId, s.id)
                : classOptions.some(
                    (c) =>
                      isClassInPlanScope(planScope, c) &&
                      isSubjectPairInPlanScope(planScope, c, s.id),
                  );
              return (
                <option key={s.id} value={s.id} disabled={!allowed}>
                  {allowed ? "" : "🔒 "}
                  {pickLabel(bengali, s.name, s.nameBn)}
                </option>
              );
            })}
          </select>

          <select
            aria-label={t("Filter by board")}
            value={filters.boardName}
            onChange={(e) =>
              patch({
                boardName: e.target.value,
                boardYear: "",
                type: "",
              })
            }
            className="h-10 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground"
            disabled={boardOptions.length === 0}
          >
            <option value="">{t("All boards")}</option>
            {boardOptions.map((b) => (
              <option key={b.value} value={b.value}>
                {bengali ? b.labelBn : b.label}
              </option>
            ))}
          </select>

          <select
            aria-label={t("Filter by year")}
            value={filters.boardYear}
            onChange={(e) =>
              patch({
                boardYear: e.target.value,
                type: "",
              })
            }
            className="h-10 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground"
            disabled={yearOptions.length === 0}
          >
            <option value="">{t("All years")}</option>
            {yearOptions.map((yr) => (
              <option key={yr} value={String(yr)}>
                {fmtNum(yr)}
              </option>
            ))}
          </select>

          <select
            aria-label={t("Filter by question type")}
            value={filters.type}
            onChange={(e) =>
              patch({ type: e.target.value as "" | "MCQ" | "CQ" })
            }
            className="h-10 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground"
            disabled={typeOptions.length === 0}
          >
            <option value="">{t("All types")}</option>
            {typeOptions.map((tp) => (
              <option key={tp} value={tp}>
                {t(tp)}
              </option>
            ))}
          </select>

          {tab === "questions" ? (
            <select
              aria-label={t("Filter by chapter")}
              value={filters.chapterId}
              onChange={(e) => patch({ chapterId: e.target.value })}
              className="h-10 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground"
              disabled={chapters.length === 0}
            >
              <option value="">{t("All chapters")}</option>
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {pickLabel(bengali, ch.title, ch.titleBn)}
                </option>
              ))}
            </select>
          ) : (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filters.q}
                onChange={(e) => patch({ q: e.target.value })}
                placeholder={t("Search question text…")}
                className="h-10 pl-8 text-xs"
              />
              {filters.q ? (
                <button
                  type="button"
                  onClick={() => patch({ q: "" })}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          )}
        </div>

        {tab === "questions" ? (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filters.q}
              onChange={(e) => patch({ q: e.target.value })}
              placeholder={t("Search question text…")}
              className="h-10 pl-10 text-sm"
            />
            {filters.q ? (
              <button
                type="button"
                onClick={() => patch({ q: "" })}
                className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
        ) : null}

        {hasLockedClasses ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface/60 px-3 py-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              {planScope.noActivePlan
                ? t("No active plan found. Activate a plan or trial to unlock classes.")
                : t("Locked classes and subjects are outside your current plan.")}
            </span>
            <Link
              href="/settings/subscription"
              className="font-semibold text-brand-700 hover:underline"
            >
              {t("Upgrade plan")}
            </Link>
          </div>
        ) : null}
      </Card>

      {/* TAB 1 & 2: BOARD PAPERS / TEST PAPERS GRID */}
      {tab === "papers" || tab === "test_papers" ? (
        loading ? (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-36 animate-pulse rounded-2xl bg-surface-alt"
              />
            ))}
          </div>
        ) : (tab === "papers" ? papers : testPapers).length === 0 ? (
          <EmptyState
            icon={FileText}
            title={t("No board papers found for the selected filters.")}
            description={t("Try a different search term or clear the filters.")}
          />
        ) : (
          <>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {(tab === "papers" ? papers : testPapers).map((paper) => {
              const badge =
                paper.kind === "board"
                  ? formatBoardYearBadge(
                      paper.boardName,
                      paper.boardYear,
                      bengali,
                    )
                  : paper.sourceName ?? paper.boardName;
              const isCreating = creatingKey === paper.key;
              const locked = !isPairAllowed(paper.classId, paper.subjectId, paper.classLevel);
              return (
                <Card
                  key={paper.key}
                  className={cn(
                    "flex flex-col justify-between gap-3.5 rounded-2xl border border-border/80 bg-white p-4 shadow-2xs transition",
                    locked ? "opacity-75" : "hover:border-brand/40",
                  )}
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {locked ? (
                          <Badge variant="muted" className="gap-1">
                            <Lock className="size-3" aria-hidden="true" />
                            {t("Locked")}
                          </Badge>
                        ) : null}
                        {paper.examLevel ? (
                          <Badge variant="brand">{paper.examLevel}</Badge>
                        ) : null}
                        {badge ? (
                          <Badge
                            variant={paper.kind === "board" ? "success" : "muted"}
                            className="max-w-[210px] truncate"
                          >
                            {badge}
                          </Badge>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-xs font-medium text-muted-foreground">
                        {pickLabel(bengali, paper.className, paper.classNameBn)}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-foreground">
                      {pickLabel(
                        bengali,
                        paper.subjectName,
                        paper.subjectNameBn,
                      )}
                    </h3>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground tabular-nums">
                        {fmtNum(paper.totalQuestions)} {t("questions")}
                      </span>
                      {paper.mcqCount > 0 ? (
                        <Badge variant="outline">
                          MCQ {fmtNum(paper.mcqCount)}
                        </Badge>
                      ) : null}
                      {paper.cqCount > 0 ? (
                        <Badge variant="outline">
                          CQ {fmtNum(paper.cqCount)}
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border-t border-border/60 pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      disabled={locked}
                      onClick={() => openPaperQuestions(paper)}
                    >
                      {locked ? <Lock className="size-3.5" /> : <Eye className="size-3.5" />}
                      {t("View Questions")}
                    </Button>
                    {canCreatePaper ? (
                      <Button
                        variant="brand"
                        size="sm"
                        className="flex-1"
                        disabled={locked || Boolean(creatingKey)}
                        onClick={() => void handleCloneBoardPaper(paper)}
                      >
                        {isCreating ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : locked ? (
                          <Lock className="size-3.5" />
                        ) : (
                          <FilePlus2 className="size-3.5" />
                        )}
                        {isCreating ? t("Creating paper…") : t("Create Paper")}
                      </Button>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>
          {(tab === "papers" ? papersHasMore : testPapersHasMore) ? (
            <div className="flex flex-col items-center gap-2 pt-2">
              <span className="text-xs text-muted-foreground">
                {fmtNum((tab === "papers" ? papers : testPapers).length)} /{" "}
                {fmtNum(tab === "papers" ? papersTotal : testPapersTotal)}
              </span>
              <Button
                variant="outline"
                disabled={loadingMore}
                onClick={() => void loadMorePapers()}
              >
                {loadingMore ? <Loader2 className="size-4 animate-spin" /> : null}
                {loadingMore ? t("Loading…") : t("Load more")}
              </Button>
            </div>
          ) : null}
        </>
        )
      ) : (
        /* TAB 2: BROWSE QUESTIONS LIST */
        <div className="flex flex-col gap-3.5">
          {selected.size > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/25 bg-brand-50/70 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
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
                  disabled={!canAddToPaper}
                  onClick={() => setAddOpen(true)}
                >
                  <Plus className="size-4" />
                  {t("Add to paper")}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {fmtNum(totalQuestions)} {t("questions")}
            </span>
            {questions.length > 0 && canAddToPaper ? (
              <Button variant="ghost" size="sm" onClick={selectAllVisible}>
                <CheckSquare className="size-3.5" />
                {t("Select all visible")}
              </Button>
            ) : null}
          </div>

          {loading ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-32 animate-pulse rounded-2xl bg-surface-alt"
                />
              ))}
            </div>
          ) : questions.length === 0 ? (
            <EmptyState
              icon={BookOpenCheck}
              title={t("No board questions match these filters.")}
              description={t("Try a different search term or clear the filters.")}
            />
          ) : (
            <>
              <ul className="flex flex-col gap-3">
                {questions.map((item) => {
                  const isSelected = selected.has(item.id);
                  const itemLocked = !isPairAllowed(item.classId, item.subjectId);
                  const badge = formatBoardYearBadge(
                    item.boardName,
                    item.boardYear,
                    bengali,
                    item.source,
                  );
                  const qTypeLabel =
                    item.type === "GROUP"
                      ? item.type
                      : bengali
                        ? typeLabelFor(item, sectionTypes).labelBn
                        : typeLabelFor(item, sectionTypes).label;
                  return (
                    <li key={item.id}>
                      <Card
                        className={cn(
                          "flex items-start gap-3 rounded-2xl border border-border/80 bg-white p-4 shadow-2xs transition",
                          itemLocked && "opacity-75",
                          isSelected && "border-brand/50 bg-brand-50/25",
                        )}
                      >
                        {canAddToPaper ? (
                          <span className="pt-1">
                            <Checkbox
                              checked={isSelected}
                              disabled={itemLocked}
                              onCheckedChange={() => toggleSelected(item.id)}
                              aria-label={t("Select question")}
                            />
                          </span>
                        ) : null}
                        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {itemLocked ? (
                                <Badge variant="muted" className="gap-1">
                                  <Lock className="size-3" aria-hidden="true" />
                                  {t("Locked")}
                                </Badge>
                              ) : null}
                              {badge ? (
                                <Badge variant="success">{badge}</Badge>
                              ) : null}
                              <Badge variant="outline">{qTypeLabel}</Badge>
                              <span className="text-xs font-medium text-muted-foreground">
                                {pickLabel(
                                  bengali,
                                  item.className,
                                  item.classNameBn,
                                )}{" "}
                                ·{" "}
                                {pickLabel(
                                  bengali,
                                  item.subjectName,
                                  item.subjectNameBn,
                                )}
                              </span>
                              {item.chapterTitle ? (
                                <Badge variant="muted">
                                  {pickLabel(
                                    bengali,
                                    item.chapterTitle,
                                    item.chapterTitleBn,
                                  )}
                                </Badge>
                              ) : null}
                            </div>
                            {item.marks != null ? (
                              <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                                {fmtNum(item.marks)} {t("marks")}
                              </span>
                            ) : null}
                          </div>

                          <div className="text-sm leading-relaxed text-foreground">
                            <QuestionBody
                              payload={item.payload}
                              language={item.language}
                              showAnswers={showAnswers}
                              showMarks={false}
                              questionTypeKey={item.questionTypeKey}
                            />
                          </div>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>

              {nextCursor ? (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="outline"
                    disabled={loadingMore}
                    onClick={() => void loadMore()}
                  >
                    {loadingMore ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : null}
                    {t("Load more")}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      <AddToPaperDialog
        open={addOpen}
        questionIds={Array.from(selected)}
        classId={filters.classId || undefined}
        onClose={() => setAddOpen(false)}
        onDone={() => {
          setAddOpen(false);
          setSelected(new Set());
        }}
      />
    </div>
  );
}
