"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { useLocale, useT } from "@/i18n/client";
import {
  ALL_CLASS_LEVELS,
  CLASS_LEVEL_ITEMS,
  CLASS_RANGE_PRESETS,
  normalizeClassLevels,
} from "@/lib/institution-types";
import { cn } from "@/lib/utils";

function levelsMatch(a: number[], b: number[]) {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export function ClassRangePicker({
  value,
  defaultValue,
  onChange,
  name,
  compact = false,
}: {
  value?: number[];
  defaultValue?: number[] | null;
  onChange?: (next: number[]) => void;
  name?: string;
  compact?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const bengali = locale === "bn";

  const [internal, setInternal] = React.useState<number[]>(
    () => normalizeClassLevels(defaultValue) ?? [...ALL_CLASS_LEVELS],
  );

  const selected = value ?? internal;
  const selectedSet = React.useMemo(() => new Set(selected), [selected]);

  function commit(next: number[]) {
    const normalized = normalizeClassLevels(next) ?? [];
    if (value === undefined) setInternal(normalized);
    onChange?.(normalized);
  }

  function toggleLevel(level: number) {
    if (selectedSet.has(level)) {
      if (selected.length <= 1) return; // keep at least 1 class selected
      commit(selected.filter((item) => item !== level));
    } else {
      commit([...selected, level]);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {name ? (
        <input type="hidden" name={name} value={JSON.stringify(selected)} />
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {CLASS_RANGE_PRESETS.map((preset) => {
          const active = levelsMatch(selected, preset.levels);
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => commit(preset.levels)}
              className={cn(
                "rounded-lg border px-2 py-1 text-[11px] font-medium transition",
                active
                  ? "border-brand bg-brand/10 text-brand"
                  : "border-border/70 bg-white text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {t.text(preset.label)}
            </button>
          );
        })}
      </div>

      <div
        className={cn(
          "grid gap-1.5 rounded-xl border border-border/80 bg-surface/30 p-2",
          compact ? "grid-cols-4 sm:grid-cols-7" : "grid-cols-4 sm:grid-cols-7",
        )}
      >
        {CLASS_LEVEL_ITEMS.map((item) => {
          const active = selectedSet.has(item.level);
          return (
            <button
              key={item.level}
              type="button"
              onClick={() => toggleLevel(item.level)}
              aria-pressed={active}
              className={cn(
                "flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-xs font-medium transition",
                active
                  ? "border-brand bg-brand text-white shadow-2xs"
                  : "border-border/70 bg-white text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {active ? <Check className="size-3 shrink-0" /> : null}
              <span className="truncate">
                {bengali ? item.labelBn.replace(" শ্রেণি", "") : item.short}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
