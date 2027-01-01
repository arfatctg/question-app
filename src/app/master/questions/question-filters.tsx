"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale, useT } from "@/i18n/client";
import { BANGLADESH_BOARDS } from "@/lib/board-questions";

const SELECT_CLASS =
  "h-11 w-full rounded-full border border-transparent bg-surface px-4 text-sm text-foreground outline-none transition focus-visible:border-border focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring/25";

type Option = {
  value: string;
  label: string;
};

export function QuestionFilters({
  initial,
  classes,
  subjects,
  chapters,
  questionTypes,
  filtered,
}: {
  initial: {
    q: string;
    classId: string;
    subjectId: string;
    chapterId: string;
    type: string;
    questionType: string;
    status: string;
    boardScope: "" | "board" | "regular";
    boardName: string;
    boardYear: string;
  };
  classes: Option[];
  subjects: Option[];
  chapters: Option[];
  questionTypes: Option[];
  filtered: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const bengali = locale === "bn";
  const router = useRouter();
  const [search, setSearch] = React.useState(initial.q);

  React.useEffect(() => {
    setSearch(initial.q);
  }, [initial.q]);

  const navigate = React.useCallback(
    (patch: Partial<typeof initial>) => {
      const next = { ...initial, q: search, ...patch };
      const params = new URLSearchParams();
      if (next.q.trim()) params.set("q", next.q.trim());
      if (next.classId) params.set("classId", next.classId);
      if (next.subjectId) params.set("subjectId", next.subjectId);
      if (next.chapterId) params.set("chapterId", next.chapterId);
      if (next.type) params.set("type", next.type);
      if (next.questionType) params.set("questionType", next.questionType);
      if (next.status) params.set("status", next.status);
      if (next.boardScope) params.set("boardScope", next.boardScope);
      if (next.boardScope === "board" && next.boardName) {
        params.set("boardName", next.boardName);
      }
      if (next.boardScope === "board" && next.boardYear) {
        params.set("boardYear", next.boardYear);
      }
      const query = params.toString();
      router.replace(
        query ? `/master/questions?${query}` : "/master/questions",
        { scroll: false },
      );
    },
    [initial, router, search],
  );

  React.useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === initial.q) return;
    const timer = setTimeout(() => {
      navigate({ q: trimmed });
    }, 300);
    return () => clearTimeout(timer);
  }, [search, initial.q, navigate]);

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <div className="relative md:col-span-2">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          name="q"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              navigate({ q: search.trim() });
            }
          }}
          placeholder={t("Search question, options or answers…")}
          aria-label={t("Search questions")}
          className="pl-11"
        />
      </div>

      <select
        name="classId"
        value={initial.classId}
        onChange={(event) =>
          navigate({
            classId: event.target.value,
            subjectId: "",
            chapterId: "",
          })
        }
        aria-label={t("Filter by class")}
        className={SELECT_CLASS}
      >
        <option value="">{t("All classes")}</option>
        {classes.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>

      {initial.classId ? (
        <select
          name="subjectId"
          value={initial.subjectId}
          onChange={(event) =>
            navigate({
              subjectId: event.target.value,
              chapterId: "",
            })
          }
          aria-label={t("Filter by subject")}
          className={SELECT_CLASS}
        >
          <option value="">{t("All subjects")}</option>
          {subjects.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      ) : null}

      {initial.classId && initial.subjectId && chapters.length > 0 ? (
        <select
          name="chapterId"
          value={initial.chapterId}
          onChange={(event) => navigate({ chapterId: event.target.value })}
          aria-label={t("Filter by chapter")}
          className={SELECT_CLASS}
        >
          <option value="">{t("All chapters")}</option>
          {chapters.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      ) : null}

      <select
        name="type"
        value={initial.type}
        onChange={(event) => navigate({ type: event.target.value })}
        aria-label={t("Filter by question type")}
        className={SELECT_CLASS}
      >
        <option value="">{t("All types")}</option>
        <option value="MCQ">{t("MCQ")}</option>
        <option value="CQ">{t("CQ")}</option>
      </select>

      <select
        name="questionType"
        value={initial.questionType}
        onChange={(event) => navigate({ questionType: event.target.value })}
        aria-label={t("Filter by question type")}
        className={SELECT_CLASS}
        disabled={questionTypes.length === 0}
      >
        <option value="">{t("All question types")}</option>
        {questionTypes.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      <select
        name="status"
        value={initial.status}
        onChange={(event) => navigate({ status: event.target.value })}
        aria-label={t("Filter by status")}
        className={SELECT_CLASS}
      >
        <option value="">{t("All statuses")}</option>
        <option value="DRAFT">{t("Draft")}</option>
        <option value="PUBLISHED">{t("Published")}</option>
        <option value="ARCHIVED">{t("Archived")}</option>
      </select>

      <select
        name="boardScope"
        value={initial.boardScope}
        onChange={(event) => {
          const val = event.target.value as "" | "board" | "regular";
          navigate({
            boardScope: val,
            ...(val !== "board" ? { boardName: "", boardYear: "" } : {}),
          });
        }}
        aria-label={t("Question source")}
        className={SELECT_CLASS}
      >
        <option value="">{t("All sources")}</option>
        <option value="board">{t("Board Questions")}</option>
        <option value="regular">{t("Regular Global")}</option>
      </select>

      {initial.boardScope === "board" ? (
        <>
          <select
            name="boardName"
            value={initial.boardName}
            onChange={(event) => navigate({ boardName: event.target.value })}
            aria-label={t("Filter by board")}
            className={SELECT_CLASS}
          >
            <option value="">{t("All boards")}</option>
            {BANGLADESH_BOARDS.map((b) => (
              <option key={b.value} value={b.value}>
                {bengali ? b.labelBn : b.label}
              </option>
            ))}
          </select>
          <select
            name="boardYear"
            value={initial.boardYear}
            onChange={(event) => navigate({ boardYear: event.target.value })}
            aria-label={t("Filter by year")}
            className={SELECT_CLASS}
          >
            <option value="">{t("All years")}</option>
            {[2026, 2025, 2024, 2023].map((yr) => (
              <option key={yr} value={String(yr)}>
                {yr}
              </option>
            ))}
          </select>
        </>
      ) : null}

      {filtered ? (
        <div className="flex items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              router.replace("/master/questions", { scroll: false });
            }}
          >
            {t("Clear")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
