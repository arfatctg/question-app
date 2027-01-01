"use client";

import * as React from "react";
import { AlertTriangle, Check, Loader2, Plus, Search } from "lucide-react";
import { QuestionBody } from "@/components/questions/question-body";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { BANGLADESH_BOARDS, formatBoardYearBadge } from "@/lib/board-questions";
import { typeLabelFor, type PaperGroupTypeLabel } from "@/lib/paper-groups";
import { buildQuestionTypeFilterOptions } from "@/lib/question-type-filter";
import { QUESTION_LANGUAGES } from "@/lib/questions";
import type {
  PaperQuestionSearchItem,
  PaperQuestionSearchResponse,
} from "@/lib/paper-types";
import { MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { cn } from "@/lib/utils";

export function BuilderSearch({
  paperId,
  chapters,
  sourceTypes,
  questionTypeKeys,
  sectionTypes,
  bengali,
  addedIds,
  limitReached,
  onAdd,
}: {
  paperId: string;
  chapters: { id: string; title: string; titleBn: string | null }[];
  sourceTypes: string[];
  questionTypeKeys: string[];
  sectionTypes: readonly PaperGroupTypeLabel[];
  bengali: boolean;
  addedIds: Set<string>;
  limitReached: boolean;
  onAdd: (item: PaperQuestionSearchItem) => void;
}) {
  const t = useT();
  const [query, setQuery] = React.useState("");
  const [chapterId, setChapterId] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("");
  const [bank, setBank] = React.useState<"all" | "global" | "board" | "library">("all");
  const [boardName, setBoardName] = React.useState("");
  const [boardYear, setBoardYear] = React.useState("");
  const [items, setItems] = React.useState<PaperQuestionSearchItem[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const requestRef = React.useRef(0);
  const sentinelRef = React.useRef<HTMLDivElement | null>(null);

  const fetchPage = React.useCallback(
    async (cursor: string | null, append: boolean) => {
      const requestId = requestRef.current + 1;
      requestRef.current = requestId;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (chapterId) params.set("chapterId", chapterId);
      if (typeFilter) params.set("questionType", typeFilter);
      if (bank !== "all") params.set("bank", bank);
      if (bank === "board" && boardName) params.set("boardName", boardName);
      if (bank === "board" && boardYear) params.set("boardYear", boardYear);
      if (cursor) params.set("cursor", cursor);
      try {
        const response = await fetch(
          `/api/papers/${paperId}/questions?${params.toString()}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as
            | { error?: string }
            | null;
          throw new Error(body?.error ?? "Could not load questions.");
        }
        const data = (await response.json()) as PaperQuestionSearchResponse;
        if (requestRef.current !== requestId) return;
        setItems((prev) => {
          const base = append ? prev : [];
          const seen = new Set(base.map((item) => item.id));
          return [...base, ...data.items.filter((item) => !seen.has(item.id))];
        });
        setNextCursor(data.nextCursor);
      } catch (cause) {
        if (requestRef.current !== requestId) return;
        setError(
          t.text(cause instanceof Error ? cause.message : null) ||
            t("Could not load questions."),
        );
        if (!append) setItems([]);
        setNextCursor(null);
      } finally {
        if (requestRef.current === requestId) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [bank, boardName, boardYear, chapterId, paperId, query, typeFilter, t],
  );

  const typeOptions = React.useMemo(
    () =>
      buildQuestionTypeFilterOptions({
        keys: questionTypeKeys,
        sourceTypes,
        types: sectionTypes,
        bengali,
      }),
    [bengali, questionTypeKeys, sectionTypes, sourceTypes],
  );

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchPage(null, false);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [fetchPage]);

  const loadMore = React.useCallback(() => {
    if (!nextCursor || loading || loadingMore) return;
    void fetchPage(nextCursor, true);
  }, [fetchPage, loading, loadingMore, nextCursor]);

  React.useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !nextCursor) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore, nextCursor]);

  return (
    <Card className="flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-white p-0 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      <div className="flex flex-col gap-2.5 border-b border-border/60 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t("Add questions")}</h2>
          <Badge variant="muted">
            {t("{count} left", { count: MAX_PAPER_ITEMS - addedIds.size })}
          </Badge>
        </div>
        <div
          role="group"
          aria-label={t("Question source")}
          className="grid grid-cols-4 gap-1 rounded-xl border border-border/70 bg-surface p-1"
        >
          {(
            [
              { value: "all", label: t("All") },
              { value: "global", label: t("Global") },
              { value: "board", label: t("Board") },
              { value: "library", label: t("My library") },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => {
                setBank(option.value);
                if (option.value !== "board") {
                  setBoardName("");
                  setBoardYear("");
                }
              }}
              className={cn(
                "rounded-lg px-2 py-1.5 text-xs font-semibold transition",
                bank === option.value
                  ? "bg-brand text-brand-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        {bank === "board" ? (
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label={t("Filter by board")}
              value={boardName}
              onChange={(event) => setBoardName(event.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs"
            >
              <option value="">{t("All boards")}</option>
              {BANGLADESH_BOARDS.map((b) => (
                <option key={b.value} value={b.value}>
                  {bengali ? b.labelBn : b.label}
                </option>
              ))}
            </select>
            <select
              aria-label={t("Filter by year")}
              value={boardYear}
              onChange={(event) => setBoardYear(event.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs"
            >
              <option value="">{t("All years")}</option>
              {[2026, 2025, 2024, 2023].map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={t("Search questions")}
            placeholder={t("Search question text…")}
            value={query}
            maxLength={120}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-8"
          />
          {loading ? (
            <Loader2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select
            aria-label={t("Filter by chapter")}
            value={chapterId}
            onChange={(event) => setChapterId(event.target.value)}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs"
          >
            <option value="">{t("All chapters")}</option>
            {chapters.map((chapter) => (
              <option key={chapter.id} value={chapter.id}>
                {chapter.titleBn || chapter.title}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Filter by question type")}
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs"
            disabled={typeOptions.length === 0}
          >
            <option value="">{t("All question types")}</option>
            {typeOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        {limitReached ? (
          <p className="border-b border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
            {t("This paper has reached the {count}-question limit.", {
              count: MAX_PAPER_ITEMS,
            })}
          </p>
        ) : null}

        {loading && items.length === 0 ? (
          <div className="flex flex-col gap-3 p-3">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-20 animate-pulse rounded-2xl bg-surface-alt"
              />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <AlertTriangle className="size-5 text-warning" />
            <p className="text-xs text-muted-foreground">{error}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchPage(null, false)}
            >
              {t("Try again")}
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            {query.trim()
              ? t("No questions match that search.")
              : chapterId
                ? t("No questions in this chapter yet.")
                : t("No questions in this class and subject yet.")}
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {items.map((item) => {
              const added = addedIds.has(item.id);
              return (
                <li key={item.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <Badge variant="outline">
                        {item.type === "GROUP"
                          ? item.type
                          : bengali
                            ? typeLabelFor(item, sectionTypes).labelBn
                            : typeLabelFor(item, sectionTypes).label}
                      </Badge>
                      <span className="truncate">
                        {item.lessonTitle ?? item.chapterTitle ?? t("Unassigned")}
                      </span>
                      <span aria-hidden>·</span>
                      <span>
                        {QUESTION_LANGUAGES.find(
                          (entry) => entry.value === item.language,
                        )?.label ?? item.language}
                      </span>
                      {item.isBoardQuestion ? (
                        <Badge variant="success">
                          {formatBoardYearBadge(
                            item.boardName,
                            item.boardYear,
                            bengali,
                            item.source,
                          ) ?? t("Board")}
                        </Badge>
                      ) : item.institutionId === null ? (
                        <Badge variant="brand">{t("Global")}</Badge>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {item.marks ?? "—"} {t("marks")}
                      </span>
                      <Button
                        variant={added ? "ghost" : "brand"}
                        size="sm"
                        className={cn("h-8 gap-1 px-3 text-xs")}
                        disabled={added || limitReached}
                        onClick={() => onAdd(item)}
                      >
                        {added ? <Check /> : <Plus />}
                        {added ? t("Added") : t("Add")}
                      </Button>
                    </div>
                  </div>
                  <div className="text-sm leading-relaxed">
                    <QuestionBody
                      payload={item.payload}
                      language={item.language}
                      showAnswers={false}
                      showMarks={false}
                      questionTypeKey={item.questionTypeKey}
                      compact
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {items.length > 0 ? (
          <div ref={sentinelRef} className="flex justify-center p-3">
            {loadingMore ? (
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            ) : nextCursor ? (
              <Button variant="ghost" size="sm" onClick={loadMore}>
                {t("Load more")}
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                {t("End of results")}
              </span>
            )}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
