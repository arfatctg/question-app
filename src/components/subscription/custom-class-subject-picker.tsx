"use client";

import * as React from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { useT } from "@/i18n/client";
import type { PlanPricingConfig } from "@/lib/plan-pricing";

export interface PickerClassItem {
  id: string;
  name: string;
  level: number;
  subjects: { id: string; name: string }[];
}

export function CustomClassSubjectPicker({
  classes,
  pricingConfig,
  selectedClassIds,
  selectedSubjects,
  onToggleClass,
  onToggleSubject,
}: {
  classes: PickerClassItem[];
  pricingConfig: PlanPricingConfig;
  selectedClassIds: string[];
  selectedSubjects: { classId: string; subjectId: string }[];
  onToggleClass: (classId: string) => void;
  onToggleSubject: (classId: string, subjectId: string) => void;
}) {
  const t = useT();
  const [expandedClassId, setExpandedClassId] = React.useState<string | null>(
    classes[0]?.id ?? null,
  );

  return (
    <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/70 bg-background">
      {classes.map((cls) => {
        const classChecked = selectedClassIds.includes(cls.id);
        const isExpanded = expandedClassId === cls.id;
        const classPrice =
          cls.level <= 5
            ? pricingConfig.perClassPlay5PriceBdt
            : pricingConfig.perClass6To12PriceBdt;
        const selectedSubCount = selectedSubjects.filter(
          (s) => s.classId === cls.id,
        ).length;

        return (
          <div key={cls.id}>
            <div className="flex items-center justify-between gap-3 bg-muted/25 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Checkbox
                  checked={classChecked}
                  onCheckedChange={() => onToggleClass(cls.id)}
                  aria-label={cls.name}
                />
                <button
                  type="button"
                  onClick={() =>
                    setExpandedClassId((prev) =>
                      prev === cls.id ? null : cls.id,
                    )
                  }
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium hover:text-primary"
                >
                  {isExpanded ? (
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate">{cls.name}</span>
                  <span className="shrink-0 text-xs font-normal text-muted-foreground">
                    (৳{classPrice.toLocaleString("en-US")}/{t("yr")})
                  </span>
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {classChecked ? (
                  <Badge variant="brand">{t("Full class")}</Badge>
                ) : selectedSubCount > 0 ? (
                  <Badge variant="muted">
                    {selectedSubCount} {t("selected")}
                  </Badge>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {cls.subjects.length} {t("subjects")}
                  </span>
                )}
              </div>
            </div>

            {isExpanded ? (
              cls.subjects.length === 0 ? (
                <div className="px-4 py-3 text-xs text-muted-foreground">
                  {t("No subjects configured for this class.")}
                </div>
              ) : (
                <div className="border-t border-border/60">
                  <div className="flex items-center justify-between border-b border-border/60 bg-muted/15 px-3 py-1.5 text-xs font-medium text-muted-foreground">
                    <span>{t("Subject")}</span>
                    <span>
                      {classChecked
                        ? t("Included")
                        : `৳${pricingConfig.perSubjectPriceBdt.toLocaleString("en-US")} / ${t("yr")}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                    {cls.subjects.map((sub) => {
                      const subChecked =
                        classChecked ||
                        selectedSubjects.some(
                          (s) => s.classId === cls.id && s.subjectId === sub.id,
                        );
                      return (
                        <div
                          key={sub.id}
                          className={`flex items-center justify-between gap-2 border-b border-r border-border/50 px-3 py-2 text-xs transition-colors ${
                            classChecked
                              ? "bg-primary/5 opacity-75"
                              : subChecked
                                ? "bg-primary/5"
                                : "hover:bg-muted/20"
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                            <Checkbox
                              checked={subChecked}
                              disabled={classChecked}
                              onCheckedChange={() =>
                                onToggleSubject(cls.id, sub.id)
                              }
                            />
                            <span className="truncate font-medium text-foreground">
                              {sub.name}
                            </span>
                          </label>
                          <span className="shrink-0 tabular-nums text-muted-foreground">
                            {classChecked
                              ? t("Included")
                              : `৳${pricingConfig.perSubjectPriceBdt.toLocaleString("en-US")}`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
