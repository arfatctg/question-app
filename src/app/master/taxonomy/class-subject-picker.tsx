"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";

export type TaxonomyClassroom = {
  id: string;
  name: string;
  nameBn: string;
  level: number;
  subjects: { id: string; name: string; nameBn: string }[];
};

export function targetKey(classId: string, subjectId: string) {
  return `${classId}:${subjectId}`;
}

export function ClassSubjectPicker({
  classrooms,
  selected,
  onChange,
  className,
}: {
  classrooms: TaxonomyClassroom[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  className?: string;
}) {
  const t = useT();
  const [activeClassId, setActiveClassId] = React.useState(() => {
    const withSelection = classrooms.find((classroom) =>
      classroom.subjects.some((subject) =>
        selected.has(targetKey(classroom.id, subject.id)),
      ),
    );
    return withSelection?.id ?? classrooms[0]?.id ?? "";
  });
  const [query, setQuery] = React.useState("");

  const active =
    classrooms.find((classroom) => classroom.id === activeClassId) ??
    classrooms[0];
  const activeSubjects = active?.subjects ?? [];
  const selectedInActive = active
    ? activeSubjects.filter((subject) =>
        selected.has(targetKey(active.id, subject.id)),
      )
    : [];
  const filteredSubjects = activeSubjects.filter((subject) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      subject.name.toLowerCase().includes(needle) ||
      subject.nameBn.toLowerCase().includes(needle)
    );
  });

  function countFor(classroom: TaxonomyClassroom) {
    return classroom.subjects.filter((subject) =>
      selected.has(targetKey(classroom.id, subject.id)),
    ).length;
  }

  function toggle(classroomId: string, subjectId: string) {
    const key = targetKey(classroomId, subjectId);
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  }

  function replaceClass(classroomId: string, subjectIds: string[]) {
    const next = new Set(selected);
    const classroom = classrooms.find((item) => item.id === classroomId);
    for (const subject of classroom?.subjects ?? []) {
      next.delete(targetKey(classroomId, subject.id));
    }
    for (const subjectId of subjectIds) {
      next.add(targetKey(classroomId, subjectId));
    }
    onChange(next);
  }

  const otherClasses = classrooms.filter(
    (classroom) => classroom.id !== active?.id && countFor(classroom) > 0,
  );

  return (
    <div
      className={cn(
        "grid grid-cols-12 overflow-hidden rounded-2xl border border-border/60",
        className,
      )}
    >
      {Array.from(selected).map((key) => (
        <input key={key} type="hidden" name="targets" value={key} />
      ))}

      <aside className="col-span-5 overflow-y-auto border-r border-border/60 bg-surface/50 p-2 sm:col-span-4">
        <p className="px-2 py-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          {t("Select class")}
        </p>
        <div className="flex flex-col gap-1">
          {classrooms.map((classroom) => {
            const isActive = classroom.id === active?.id;
            const count = countFor(classroom);
            const total = classroom.subjects.length;
            return (
              <button
                key={classroom.id}
                type="button"
                onClick={() => {
                  setActiveClassId(classroom.id);
                  setQuery("");
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-surface",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate font-bengali text-xs font-semibold">
                    {classroom.nameBn}
                  </span>
                  <span
                    className={cn(
                      "block truncate text-[11px]",
                      isActive
                        ? "text-primary-foreground/70"
                        : "text-muted-foreground",
                    )}
                  >
                    {classroom.name}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px]",
                    isActive
                      ? "bg-white/20 text-primary-foreground"
                      : count > 0
                        ? "bg-[#e8f2e2] font-medium text-[#1d4a00]"
                        : "bg-surface-alt text-muted-foreground",
                  )}
                >
                  {count}/{total}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      <div className="col-span-7 flex min-h-0 flex-col sm:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              <span className="font-bengali">{active?.nameBn}</span>{" "}
              <span className="font-normal text-muted-foreground">
                ({active?.name})
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              {t("{selected} of {total} subjects selected", {
                selected: selectedInActive.length,
                total: activeSubjects.length,
              })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                replaceClass(
                  active?.id ?? "",
                  selectedInActive.length === activeSubjects.length
                    ? []
                    : activeSubjects.map((subject) => subject.id),
                )
              }
              disabled={activeSubjects.length === 0}
              className="rounded-lg border border-border/70 px-2.5 py-1.5 text-xs font-medium transition hover:bg-surface disabled:opacity-50"
            >
              {selectedInActive.length === activeSubjects.length &&
              activeSubjects.length > 0
                ? t("Deselect all")
                : t("Select all")}
            </button>
            <select
              value=""
              onChange={(event) => {
                const sourceId = event.target.value;
                if (!sourceId || !active) return;
                const source = classrooms.find(
                  (classroom) => classroom.id === sourceId,
                );
                const sourceIds = new Set(
                  (source?.subjects ?? [])
                    .filter((subject) =>
                      selected.has(targetKey(sourceId, subject.id)),
                    )
                    .map((subject) => subject.id),
                );
                replaceClass(
                  active.id,
                  active.subjects
                    .filter((subject) => sourceIds.has(subject.id))
                    .map((subject) => subject.id),
                );
              }}
              className="rounded-lg border border-border/70 bg-white px-2.5 py-1.5 text-xs font-medium transition hover:bg-surface focus:outline-none disabled:opacity-50"
              disabled={otherClasses.length === 0}
            >
              <option value="">{t("Copy from…")}</option>
              {otherClasses.map((classroom) => (
                <option key={classroom.id} value={classroom.id}>
                  {classroom.nameBn} ({countFor(classroom)})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="px-4 pt-3">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Filter subjects in this class…")}
            className="h-9 bg-surface/50 text-xs"
          />
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {activeSubjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No subjects are linked to this class.")}
            </p>
          ) : filteredSubjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No subjects match this filter.")}
            </p>
          ) : (
            filteredSubjects.map((subject) => {
              const checked = selected.has(
                targetKey(active!.id, subject.id),
              );
              return (
                <button
                  key={subject.id}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggle(active!.id, subject.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition",
                    checked
                      ? "border-primary bg-surface/80"
                      : "border-border/70 bg-white hover:border-border",
                  )}
                >
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span
                      className={cn(
                        "truncate font-bengali text-sm",
                        checked
                          ? "font-medium text-foreground"
                          : "text-foreground/80",
                      )}
                    >
                      {subject.nameBn}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {subject.name}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-md border transition",
                      checked
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-white",
                    )}
                  >
                    {checked ? <Check className="size-3.5" strokeWidth={3} /> : null}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
