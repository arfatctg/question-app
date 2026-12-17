"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/client";
import {
  executePromotion,
  previewPromotion,
  type PromotionPreviewRow,
} from "@/lib/student-actions";

const SELECT_CLASS =
  "h-10 rounded-xl border border-border/70 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25";

export function PromoteWorkspace({
  initialFromYear,
  initialToYear,
  classes,
  exams,
}: {
  initialFromYear: string;
  initialToYear: string;
  classes: { id: string; name: string; nameBn: string; level: number }[];
  exams: {
    id: string;
    name: string;
    academicYear: string | null;
    weightage: number;
  }[];
}) {
  const t = useT();
  const router = useRouter();
  const [fromYear, setFromYear] = React.useState(initialFromYear);
  const [toYear, setToYear] = React.useState(initialToYear);
  const [fromClassId, setFromClassId] = React.useState(classes[0]?.id ?? "");
  const [toClassId, setToClassId] = React.useState(
    classes[1]?.id ?? classes[0]?.id ?? "",
  );
  const [fromSection, setFromSection] = React.useState("__ALL__");
  const [toSection, setToSection] = React.useState("");
  const [selectedExamIds, setSelectedExamIds] = React.useState<string[]>(() =>
    exams.filter((e) => (e.academicYear || initialFromYear) === initialFromYear).slice(0, 1).map((e) => e.id),
  );

  const [loadingPreview, setLoadingPreview] = React.useState(false);
  const [executing, setExecuting] = React.useState(false);
  const [rows, setRows] = React.useState<PromotionPreviewRow[]>([]);

  const yearExams = React.useMemo(
    () =>
      exams.filter(
        (e) => !e.academicYear || e.academicYear === fromYear,
      ),
    [exams, fromYear],
  );

  function toggleExam(id: string) {
    setSelectedExamIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handlePreview() {
    setLoadingPreview(true);
    try {
      const res = await previewPromotion({
        fromYear,
        fromClassId,
        fromSection,
        examIds: selectedExamIds,
      });
      if (!res.ok) {
        toast.error(res.error);
        setRows([]);
        return;
      }
      setRows(res.rows);
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirm() {
    if (rows.length === 0) return;
    setExecuting(true);
    try {
      const res = await executePromotion({
        fromClassId,
        toYear,
        toClassId,
        toSection,
        entries: rows.map((r) => ({
          enrollmentId: r.enrollmentId,
          studentId: r.studentId,
          action: r.action,
          newRollNumber: r.newRoll,
        })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(t("{count} students promoted.", { count: res.count }));
      router.push(`/students?year=${encodeURIComponent(toYear)}&classId=${toClassId}`);
    } finally {
      setExecuting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Link
        href={`/students?year=${encodeURIComponent(fromYear)}`}
        className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t("Students & Sessions")}
      </Link>

      <PageHeader
        title={t("Promote students to next session")}
        description={t(
          "Manage student enrollments, roll numbers, academic history and promotions.",
        )}
      />

      <Card className="p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("From session")}
            </span>
            <Input
              value={fromYear}
              onChange={(e) => setFromYear(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("From class")}
            </span>
            <select
              value={fromClassId}
              onChange={(e) => {
                const nextId = e.target.value;
                setFromClassId(nextId);
                const idx = classes.findIndex((c) => c.id === nextId);
                if (idx >= 0 && classes[idx + 1]) {
                  setToClassId(classes[idx + 1].id);
                }
              }}
              className={SELECT_CLASS}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameBn} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("To session")}
            </span>
            <Input
              value={toYear}
              onChange={(e) => setToYear(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("To class")}
            </span>
            <select
              value={toClassId}
              onChange={(e) => setToClassId(e.target.value)}
              className={SELECT_CLASS}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameBn} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("Target section")}
            </span>
            <Input
              value={toSection}
              onChange={(e) => setToSection(e.target.value)}
              placeholder="A"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-col gap-2 border-t border-border/60 pt-4">
          <span className="text-xs font-medium text-muted-foreground">
            {t("Result basis")}
          </span>
          <div className="flex flex-wrap gap-2">
            {yearExams.map((ex) => {
              const active = selectedExamIds.includes(ex.id);
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => toggleExam(ex.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-brand bg-brand/10 text-brand"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {ex.name} ({ex.weightage}%)
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={loadingPreview}
            onClick={handlePreview}
          >
            {loadingPreview ? <Loader2 className="animate-spin" /> : null}
            {t("Preview promotion")}
            <ArrowRight />
          </Button>
        </div>
      </Card>

      {rows.length > 0 ? (
        <Card>
          <CardContent className="p-0">
            <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
              <span className="text-sm font-semibold">
                {rows.length} {t("Students")}
              </span>
              <Button
                variant="brand"
                disabled={executing}
                onClick={handleConfirm}
              >
                {executing ? <Loader2 className="animate-spin" /> : <Check />}
                {t("Confirm promotion")}
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border/70 bg-surface/60 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t("Merit")}</th>
                    <th className="px-4 py-3 font-medium">{t("Student name")}</th>
                    <th className="px-4 py-3 font-medium">{t("GPA")}</th>
                    <th className="px-4 py-3 font-medium">{t("Status")}</th>
                    <th className="px-4 py-3 font-medium">{t("Old roll")}</th>
                    <th className="px-4 py-3 font-medium">{t("New roll")}</th>
                    <th className="px-4 py-3 font-medium">{t("Action")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {rows.map((row) => (
                    <tr key={row.enrollmentId} className="hover:bg-surface/40">
                      <td className="px-4 py-2.5 font-bold tabular-nums">
                        {row.meritPosition ?? "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{row.name}</p>
                        {row.nameBn ? (
                          <p className="font-bengali text-xs text-muted-foreground">
                            {row.nameBn}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {row.gpa.toFixed(2)} ({row.grade})
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={row.passed ? "success" : "danger"}>
                          {row.passed ? t("Passed") : t("Failed")}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">{row.oldRoll}</td>
                      <td className="px-4 py-2.5">
                        <Input
                          type="number"
                          min={1}
                          value={row.newRoll}
                          onChange={(e) => {
                            const val = Number.parseInt(e.target.value, 10) || 1;
                            setRows((prev) =>
                              prev.map((r) =>
                                r.enrollmentId === row.enrollmentId
                                  ? { ...r, newRoll: val }
                                  : r,
                              ),
                            );
                          }}
                          className="h-8 w-20 text-center"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <select
                          value={row.action}
                          onChange={(e) => {
                            const action = e.target.value as "PROMOTE" | "RETAIN";
                            setRows((prev) =>
                              prev.map((r) =>
                                r.enrollmentId === row.enrollmentId
                                  ? { ...r, action }
                                  : r,
                              ),
                            );
                          }}
                          className={SELECT_CLASS}
                        >
                          <option value="PROMOTE">{t("Promote")}</option>
                          <option value="RETAIN">{t("Retain")}</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
