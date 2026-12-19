"use client";

import * as React from "react";
import {
  Award,
  CheckCircle2,
  FileText,
  Printer,
  ScanLine,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/i18n/client";

export function PaperPreviewShowcase() {
  const t = useT();
  const [activeTab, setActiveTab] = React.useState<"paper" | "scan" | "result">(
    "paper",
  );

  return (
    <div className="relative mx-auto w-full max-w-xl">
      {/* Subtle ambient glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-4 -z-10 rounded-3xl bg-gradient-to-tr from-brand/15 via-emerald-400/10 to-amber-300/15 blur-2xl"
      />

      <div className="overflow-hidden rounded-2xl border border-border/80 bg-white shadow-xl transition-all duration-300 hover:shadow-2xl">
        {/* Window top bar + mode switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/30 px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-rose-400/80" />
            <span className="size-2.5 rounded-full bg-amber-400/80" />
            <span className="size-2.5 rounded-full bg-emerald-500/80" />
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-background p-0.5 shadow-xs">
            <button
              type="button"
              onClick={() => setActiveTab("paper")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTab === "paper"
                  ? "bg-brand text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <FileText className="size-3.5" />
              {t("Question Paper")}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("scan")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTab === "scan"
                  ? "bg-brand text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <ScanLine className="size-3.5" />
              {t("AI Scan")}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("result")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTab === "result"
                  ? "bg-brand text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Award className="size-3.5" />
              {t("Result Card")}
            </button>
          </div>
        </div>

        {/* Showcase body */}
        <div className="min-h-[290px] p-5 text-left">
          {activeTab === "paper" ? (
            <div className="space-y-3 animate-in fade-in duration-200">
              <div className="border-b border-border/70 pb-2.5 text-center">
                <div className="text-sm font-bold">
                  Sunrise High School · Dhaka
                </div>
                <div className="text-xs text-muted-foreground">
                  Annual Examination — Class 9 · Mathematics (CQ) · Time: 2h 30m
                </div>
              </div>
              <div className="rounded-lg bg-muted/30 px-3 py-1.5 text-center text-xs font-bold">
                Part A : Algebra &amp; Geometry (50 Marks)
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">
                    1. If x + 1/x = √3, answer the following:
                  </p>
                  <span className="shrink-0 font-bold">10</span>
                </div>
                <div className="space-y-1 pl-4 text-muted-foreground">
                  <p>(a) Find the value of x² + 1/x². [2]</p>
                  <p>(b) Prove that x³ + 1/x³ = 0. [4]</p>
                  <p>(c) Determine the value of x⁶ + 1/x⁶. [4]</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-2">
                <Badge variant="brand">
                  <Printer className="mr-1 size-3" />
                  Booklet · Divided · General
                </Badge>
                <Badge variant="muted">Math &amp; Tables</Badge>
              </div>
            </div>
          ) : activeTab === "scan" ? (
            <div className="space-y-3 animate-in fade-in duration-200">
              <div className="flex items-center justify-between rounded-xl border border-dashed border-brand/40 bg-brand-50/50 p-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-brand text-white">
                    <Sparkles className="size-4" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold">
                      {t("Printed Paper Photo / PDF")}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {t("Auto-detects CQ, MCQ, Passages, Math & Tables")}
                    </div>
                  </div>
                </div>
                <Badge variant="success">12 {t("extracted")}</Badge>
              </div>
              <div className="space-y-2 rounded-xl border border-border/70 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Q1 · MCQ</span>
                  <CheckCircle2 className="size-4 text-emerald-600" />
                </div>
                <p className="text-muted-foreground">
                  Which of the following is an irrational number?
                </p>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] text-muted-foreground">
                  <span className="rounded bg-muted/40 px-2 py-1">A. √4</span>
                  <span className="rounded bg-emerald-50 px-2 py-1 font-medium text-emerald-800">
                    B. √5 ✓
                  </span>
                  <span className="rounded bg-muted/40 px-2 py-1">C. 0.25</span>
                  <span className="rounded bg-muted/40 px-2 py-1">D. 3/7</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 animate-in fade-in duration-200">
              <div className="flex items-center justify-between border-b border-border/70 pb-2">
                <div>
                  <div className="text-xs font-bold">
                    Academic Transcript · 2026
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Rafi Ahmed · Roll 1 · Class 8 (A)
                  </div>
                </div>
                <Badge variant="success">GPA 5.00 · A+</Badge>
              </div>
              <div className="overflow-hidden rounded-lg border border-border/70 text-[11px]">
                <table className="w-full border-collapse">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-2.5 py-1.5 text-left">{t("Subject")}</th>
                      <th className="px-2.5 py-1.5 text-right">{t("Marks")}</th>
                      <th className="px-2.5 py-1.5 text-right">{t("Grade")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    <tr>
                      <td className="px-2.5 py-1.5">Bangla</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">88</td>
                      <td className="px-2.5 py-1.5 text-right font-semibold">A+</td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-1.5">English</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">84</td>
                      <td className="px-2.5 py-1.5 text-right font-semibold">A+</td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-1.5">Mathematics</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">95</td>
                      <td className="px-2.5 py-1.5 text-right font-semibold">A+</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="brand">{t("Admit Cards")}</Badge>
                <Badge variant="muted">{t("PDF Export")}</Badge>
                <Badge variant="muted">{t("Auto Promotion")}</Badge>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
