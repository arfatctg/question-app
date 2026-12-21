"use client";

import * as React from "react";
import Link from "next/link";
import { useT } from "@/i18n/client";

export type CurriculumSubjectCardItem = {
  id: string;
  name: string;
  nameBn: string | null;
  subjectCode: string | null;
  mapped: boolean;
  enabled: boolean;
  chapterCount: number;
};

export function CurriculumSubjectGrid({
  classId,
  className,
  selectedSubjectId,
  subjects,
}: {
  classId: string;
  className: string;
  selectedSubjectId: string;
  subjects: CurriculumSubjectCardItem[];
}) {
  const t = useT();
  const [query, setQuery] = React.useState("");

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? subjects.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.nameBn && s.nameBn.toLowerCase().includes(q)) ||
            (s.subjectCode && s.subjectCode.toLowerCase().includes(q)),
        )
      : [...subjects];

    const rank = (s: CurriculumSubjectCardItem) =>
      s.mapped && s.enabled ? 0 : s.mapped ? 1 : 2;

    return [...list].sort((a, b) => rank(a) - rank(b));
  }, [subjects, query]);

  return (
    <section className="space-y-4 rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-neutral-900">
            {className} — {t("Subjects")}
          </h2>
          <p className="text-xs text-neutral-500">
            {t("Click a subject to manage its code, mapping status, and chapters.")}
          </p>
        </div>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("Filter subjects...")}
          className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:bg-white focus:outline-none sm:w-56"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="py-4 text-center text-xs text-neutral-500">
          {t("No subjects match your filter.")}
        </p>
      ) : (
        <div className="relative max-h-[420px] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((sub) => {
              const selected = sub.id === selectedSubjectId;
              const statusText = !sub.mapped
                ? t("Unmapped")
                : sub.enabled
                  ? t("Active")
                  : t("Disabled");
              const statusClass = !sub.mapped
                ? "bg-neutral-100 text-neutral-500"
                : sub.enabled
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                  : "bg-amber-50 text-amber-800 border border-amber-200/70";

              return (
                <Link
                  key={sub.id}
                  href={`/master/taxonomy?tab=curriculum&classId=${encodeURIComponent(classId)}&subjectId=${encodeURIComponent(sub.id)}`}
                  scroll={false}
                  className={`flex flex-col justify-between gap-2 rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? "border-neutral-950 bg-neutral-50 ring-1 ring-neutral-950"
                      : "border-neutral-200 bg-white hover:border-neutral-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-neutral-900">
                      {sub.name}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClass}`}
                    >
                      {statusText}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-neutral-500">
                    <span>
                      {t("Code")}: {sub.subjectCode || "—"}
                    </span>
                    <span>
                      {t.plural(sub.chapterCount, {
                        one: "{count} chapter",
                        other: "{count} chapters",
                      })}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
