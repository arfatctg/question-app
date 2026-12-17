"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRightLeft,
  ArrowUpRight,
  Download,
  History,
  Loader2,
  Pencil,
  Plus,
  Search,
  Upload,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import {
  bulkImportStudents,
  createStudentAndEnroll,
  getStudentHistory,
  setStudentStatus,
  updateStudentAndEnrollment,
  type BulkStudentRow,
  type StudentHistoryEntry,
} from "@/lib/student-actions";

type ClassOption = {
  id: string;
  name: string;
  nameBn: string;
  level: number;
};

export type StudentEnrollmentRow = {
  enrollmentId: string;
  academicYear: string;
  classId: string;
  className: string;
  classNameBn: string;
  section: string;
  rollNumber: number;
  enrollmentStatus: string;
  student: {
    id: string;
    studentCode: string;
    name: string;
    nameBn: string | null;
    guardianName: string | null;
    phone: string | null;
    status: "ACTIVE" | "INACTIVE" | "TRANSFERRED";
    statusNote: string | null;
  };
};

const SELECT_CLASS =
  "h-10 rounded-xl border border-border/70 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25";

function parseCsvStudents(raw: string): BulkStudentRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: BulkStudentRow[] = [];
  for (const line of lines) {
    const parts = line.includes("\t")
      ? line.split("\t")
      : line.split(",").map((p) => p.trim());
    const roll = Number.parseInt(parts[0] ?? "", 10);
    if (!Number.isFinite(roll) || roll < 1) continue; // skips header row automatically
    const name = (parts[1] ?? "").trim();
    if (!name) continue;
    rows.push({
      rollNumber: roll,
      name,
      nameBn: parts[2]?.trim() || undefined,
      guardianName: parts[3]?.trim() || undefined,
      phone: parts[4]?.trim() || undefined,
      studentCode: parts[5]?.trim() || undefined,
    });
  }
  return rows;
}

export function StudentsWorkspace({
  years,
  selectedYear,
  selectedClassId,
  selectedSection,
  selectedStatus,
  searchQuery,
  classes,
  sections,
  canManage,
  rows,
}: {
  years: string[];
  selectedYear: string;
  selectedClassId: string;
  selectedSection: string;
  selectedStatus: string;
  searchQuery: string;
  classes: ClassOption[];
  sections: string[];
  canManage: boolean;
  rows: StudentEnrollmentRow[];
}) {
  const t = useT();
  const router = useRouter();
  const [q, setQ] = React.useState(searchQuery);

  const [addOpen, setAddOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<StudentEnrollmentRow | null>(null);
  const [bulkOpen, setBulkOpen] = React.useState(false);
  const [statusTarget, setStatusTarget] = React.useState<{
    row: StudentEnrollmentRow;
    nextStatus: "ACTIVE" | "INACTIVE" | "TRANSFERRED";
  } | null>(null);
  const [historyTarget, setHistoryTarget] = React.useState<{
    loading: boolean;
    studentName: string;
    studentCode: string;
    history: StudentHistoryEntry[];
  } | null>(null);

  // Add/Edit form state
  const [formClassId, setFormClassId] = React.useState(
    selectedClassId || classes[0]?.id || "",
  );
  const [formSection, setFormSection] = React.useState(selectedSection);
  const [formRoll, setFormRoll] = React.useState("");
  const [formCode, setFormCode] = React.useState("");
  const [formName, setFormName] = React.useState("");
  const [formNameBn, setFormNameBn] = React.useState("");
  const [formGuardian, setFormGuardian] = React.useState("");
  const [formPhone, setFormPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  // Bulk import state
  const [bulkClassId, setBulkClassId] = React.useState(
    selectedClassId || classes[0]?.id || "",
  );
  const [bulkSection, setBulkSection] = React.useState(selectedSection);
  const [bulkText, setBulkText] = React.useState("");
  const parsedBulk = React.useMemo(() => parseCsvStudents(bulkText), [bulkText]);

  // Status note
  const [statusNote, setStatusNote] = React.useState("");

  function updateFilter(patch: Record<string, string>) {
    const params = new URLSearchParams();
    const next = {
      year: selectedYear,
      classId: selectedClassId,
      section: selectedSection,
      status: selectedStatus,
      q,
      ...patch,
    };
    if (next.year) params.set("year", next.year);
    if (next.classId) params.set("classId", next.classId);
    if (next.section) params.set("section", next.section);
    if (next.status) params.set("status", next.status);
    if (next.q.trim()) params.set("q", next.q.trim());
    router.push(`/students?${params.toString()}`);
  }

  function openAdd() {
    setEditing(null);
    setFormClassId(selectedClassId || classes[0]?.id || "");
    setFormSection(selectedSection);
    setFormRoll(String((rows[rows.length - 1]?.rollNumber ?? 0) + 1));
    setFormCode("");
    setFormName("");
    setFormNameBn("");
    setFormGuardian("");
    setFormPhone("");
    setAddOpen(true);
  }

  function openEdit(row: StudentEnrollmentRow) {
    setEditing(row);
    setFormClassId(row.classId);
    setFormSection(row.section);
    setFormRoll(String(row.rollNumber));
    setFormCode(row.student.studentCode);
    setFormName(row.student.name);
    setFormNameBn(row.student.nameBn ?? "");
    setFormGuardian(row.student.guardianName ?? "");
    setFormPhone(row.student.phone ?? "");
    setAddOpen(true);
  }

  async function saveStudent(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const roll = Number.parseInt(formRoll, 10);
      if (editing) {
        const res = await updateStudentAndEnrollment({
          studentId: editing.student.id,
          enrollmentId: editing.enrollmentId,
          classId: formClassId,
          section: formSection,
          rollNumber: roll,
          studentCode: formCode,
          name: formName,
          nameBn: formNameBn,
          guardianName: formGuardian,
          phone: formPhone,
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(t("Student updated."));
      } else {
        const res = await createStudentAndEnroll({
          academicYear: selectedYear,
          classId: formClassId,
          section: formSection,
          rollNumber: roll,
          studentCode: formCode || undefined,
          name: formName,
          nameBn: formNameBn,
          guardianName: formGuardian,
          phone: formPhone,
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(t("Student added."));
      }
      setAddOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkImport() {
    if (parsedBulk.length === 0) return;
    setBusy(true);
    try {
      const res = await bulkImportStudents({
        academicYear: selectedYear,
        classId: bulkClassId,
        section: bulkSection,
        rows: parsedBulk,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(t("{count} students imported.", { count: res.imported }));
      if (res.skipped > 0) {
        toast.info(
          t("{count} skipped (duplicate roll or invalid).", {
            count: res.skipped,
          }),
        );
      }
      setBulkOpen(false);
      setBulkText("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function confirmStatusChange() {
    if (!statusTarget) return;
    setBusy(true);
    try {
      const res = await setStudentStatus({
        studentId: statusTarget.row.student.id,
        status: statusTarget.nextStatus,
        statusNote,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(t("Student status updated."));
      setStatusTarget(null);
      setStatusNote("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function openHistory(row: StudentEnrollmentRow) {
    setHistoryTarget({
      loading: true,
      studentName: row.student.nameBn || row.student.name,
      studentCode: row.student.studentCode,
      history: [],
    });
    const res = await getStudentHistory(row.student.id);
    if (!res.ok) {
      toast.error(res.error);
      setHistoryTarget(null);
      return;
    }
    setHistoryTarget({
      loading: false,
      studentName: res.student.nameBn || res.student.name,
      studentCode: res.student.studentCode,
      history: res.history,
    });
  }

  function downloadSampleCsv() {
    const csv =
      "Roll,Name,Bengali Name,Guardian,Phone,Student ID\n1,Rahim Uddin,রহিম উদ্দিন,Karim Uddin,01711000001,\n2,Fatema Akter,ফাতেমা আক্তার,Jamal Mia,01711000002,\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `students-${selectedYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Students & Sessions")}
        description={t(
          "Manage student enrollments, roll numbers, academic history and promotions.",
        )}
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline">
                <Link href={`/students/promote?fromYear=${encodeURIComponent(selectedYear)}`}>
                  <ArrowUpRight />
                  {t("Promote students")}
                </Link>
              </Button>
              <Button variant="outline" onClick={() => setBulkOpen(true)}>
                <Upload />
                {t("Bulk import")}
              </Button>
              <Button variant="brand" onClick={openAdd}>
                <Plus />
                {t("Add student")}
              </Button>
            </div>
          ) : null
        }
      />

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label={t("Academic year")}
            value={selectedYear}
            onChange={(e) => updateFilter({ year: e.target.value })}
            className={SELECT_CLASS}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label={t("Class")}
            value={selectedClassId}
            onChange={(e) => updateFilter({ classId: e.target.value })}
            className={SELECT_CLASS}
          >
            <option value="">{t("All classes")}</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameBn} · {c.name}
              </option>
            ))}
          </select>

          {sections.length > 0 ? (
            <select
              aria-label={t("Section")}
              value={selectedSection}
              onChange={(e) => updateFilter({ section: e.target.value })}
              className={SELECT_CLASS}
            >
              <option value="">{t("All sections")}</option>
              {sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : null}

          <select
            aria-label={t("Status")}
            value={selectedStatus}
            onChange={(e) => updateFilter({ status: e.target.value })}
            className={SELECT_CLASS}
          >
            <option value="ACTIVE">{t("Active")}</option>
            <option value="INACTIVE">{t("Inactive")}</option>
            <option value="TRANSFERRED">{t("Transferred")}</option>
            <option value="ALL">{t("All")}</option>
          </select>

          <form
            className="relative min-w-52 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              updateFilter({ q });
            }}
          >
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("Search")}
              className="h-10 pl-9"
            />
          </form>
        </div>
      </Card>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Users}
                title={t("No students match those filters")}
                description={t(
                  "Add students one by one or import a list from CSV/Excel.",
                )}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border/70 bg-surface/60 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t("Roll")}</th>
                    <th className="px-4 py-3 font-medium">{t("Student ID")}</th>
                    <th className="px-4 py-3 font-medium">{t("Student name")}</th>
                    <th className="px-4 py-3 font-medium">{t("Class")}</th>
                    <th className="px-4 py-3 font-medium">{t("Guardian")}</th>
                    <th className="px-4 py-3 font-medium">{t("Status")}</th>
                    <th className="px-4 py-3 text-right font-medium">
                      {t("Actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {rows.map((row) => (
                    <tr key={row.enrollmentId} className="hover:bg-surface/40">
                      <td className="px-4 py-3 font-semibold tabular-nums">
                        {row.rollNumber}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                        {row.student.studentCode}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{row.student.name}</p>
                        {row.student.nameBn ? (
                          <p className="font-bengali text-xs text-muted-foreground">
                            {row.student.nameBn}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-bengali">{row.classNameBn}</span>
                        {row.section ? (
                          <Badge variant="muted" className="ml-1.5">
                            {row.section}
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        <p>{row.student.guardianName || "—"}</p>
                        {row.student.phone ? <p>{row.student.phone}</p> : null}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            row.student.status === "ACTIVE"
                              ? "success"
                              : row.student.status === "TRANSFERRED"
                                ? "warning"
                                : "muted"
                          }
                        >
                          {row.student.status === "ACTIVE"
                            ? t("Active")
                            : row.student.status === "TRANSFERRED"
                              ? t("Transferred")
                              : t("Inactive")}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            title={t("Enrollment history")}
                            onClick={() => openHistory(row)}
                          >
                            <History className="size-4" />
                          </Button>
                          {canManage ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                title={t("Edit")}
                                onClick={() => openEdit(row)}
                              >
                                <Pencil className="size-4" />
                              </Button>
                              {row.student.status === "ACTIVE" ? (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    title={t("Mark transferred")}
                                    onClick={() =>
                                      setStatusTarget({
                                        row,
                                        nextStatus: "TRANSFERRED",
                                      })
                                    }
                                  >
                                    <ArrowRightLeft className="size-4" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    title={t("Deactivate")}
                                    onClick={() =>
                                      setStatusTarget({
                                        row,
                                        nextStatus: "INACTIVE",
                                      })
                                    }
                                  >
                                    <UserX className="size-4" />
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  title={t("Reactivate")}
                                  onClick={() =>
                                    setStatusTarget({
                                      row,
                                      nextStatus: "ACTIVE",
                                    })
                                  }
                                >
                                  <UserCheck className="size-4" />
                                </Button>
                              )}
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Student Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t("Edit student") : t("Add student")} ({selectedYear})
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={saveStudent} className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">{t("Class")}</span>
                <select
                  value={formClassId}
                  onChange={(e) => setFormClassId(e.target.value)}
                  required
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
                  {t("Section")}
                </span>
                <Input
                  value={formSection}
                  onChange={(e) => setFormSection(e.target.value)}
                  placeholder="A"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Roll number")}
                </span>
                <Input
                  type="number"
                  min={1}
                  required
                  value={formRoll}
                  onChange={(e) => setFormRoll(e.target.value)}
                />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Student name")} *
                </span>
                <Input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Bengali name")}
                </span>
                <Input
                  value={formNameBn}
                  onChange={(e) => setFormNameBn(e.target.value)}
                  className="font-bengali"
                />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Student ID")}
                </span>
                <Input
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  placeholder="Auto"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Guardian name")}
                </span>
                <Input
                  value={formGuardian}
                  onChange={(e) => setFormGuardian(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Phone")}
                </span>
                <Input
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                />
              </label>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
              >
                {t("Cancel")}
              </Button>
              <Button type="submit" variant="brand" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t("Save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk Import Dialog */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {t("Bulk import")} ({selectedYear})
            </DialogTitle>
            <DialogDescription>
              {t(
                "Paste or upload CSV (Roll, Name, Bengali Name, Guardian, Phone)",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">{t("Class")}</span>
                <select
                  value={bulkClassId}
                  onChange={(e) => setBulkClassId(e.target.value)}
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
                  {t("Section")}
                </span>
                <Input
                  value={bulkSection}
                  onChange={(e) => setBulkSection(e.target.value)}
                  placeholder="A"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="file"
                accept=".csv,.txt"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setBulkText(await file.text());
                }}
                className="text-xs"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={downloadSampleCsv}
              >
                <Download className="size-3.5" />
                {t("Download sample CSV")}
              </Button>
            </div>

            <Textarea
              rows={8}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={"1, Rahim Uddin, রহিম উদ্দিন, Karim Uddin, 01711000001\n2, Fatema Akter, ফাতেমা আক্তার, Jamal Mia, 01711000002"}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setBulkOpen(false)}
              >
                {t("Cancel")}
              </Button>
              <Button
                type="button"
                variant="brand"
                disabled={busy || parsedBulk.length === 0}
                onClick={handleBulkImport}
              >
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t("Import {count} students", { count: parsedBulk.length })}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Status Change Dialog */}
      <Dialog
        open={Boolean(statusTarget)}
        onOpenChange={(open) => {
          if (!open) setStatusTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {statusTarget?.nextStatus === "TRANSFERRED"
                ? t("Mark transferred")
                : statusTarget?.nextStatus === "INACTIVE"
                  ? t("Deactivate")
                  : t("Reactivate")}
            </DialogTitle>
            <DialogDescription>
              {statusTarget?.row.student.name} ({statusTarget?.row.student.studentCode})
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label>{t("Reason or note (optional)")}</Label>
            <Input
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setStatusTarget(null)}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              variant="brand"
              disabled={busy}
              onClick={confirmStatusChange}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t("Save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Enrollment History Dialog */}
      <Dialog
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) setHistoryTarget(null);
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("Enrollment history")} · {historyTarget?.studentName}
            </DialogTitle>
            <DialogDescription>
              {historyTarget?.studentCode} —{" "}
              {t(
                "View past classes, roll numbers and result cards across academic years.",
              )}
            </DialogDescription>
          </DialogHeader>
          {historyTarget?.loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : historyTarget && historyTarget.history.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("No enrollment history found.")}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {historyTarget?.history.map((entry) => (
                <div
                  key={entry.enrollmentId}
                  className="rounded-2xl border border-border/70 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        {entry.academicYear} ·{" "}
                        <span className="font-bengali">{entry.classNameBn}</span>{" "}
                        ({entry.className})
                        {entry.section ? ` · ${entry.section}` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t("Roll")}: {entry.rollNumber}
                      </p>
                    </div>
                    <Badge
                      variant={
                        entry.status === "PROMOTED"
                          ? "success"
                          : entry.status === "RETAINED"
                            ? "warning"
                            : "muted"
                      }
                    >
                      {entry.status === "PROMOTED"
                        ? t("Promoted")
                        : entry.status === "RETAINED"
                          ? t("Retained")
                          : t("Enrolled")}
                    </Badge>
                  </div>
                  {entry.exams.length > 0 ? (
                    <div className="mt-3 space-y-1.5 border-t border-border/50 pt-2 text-xs">
                      {entry.exams.map((ex) => (
                        <div
                          key={ex.examId}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="font-medium">
                            {ex.examName}
                            {!ex.countsForResult ? (
                              <span className="ml-1.5 text-muted-foreground">
                                ({t("This exam does not count toward results.")})
                              </span>
                            ) : null}
                          </span>
                          <div className="flex items-center gap-2 tabular-nums">
                            <span>
                              {ex.totalObtained}/{ex.totalFullMarks}
                            </span>
                            <Badge variant={ex.passed ? "success" : "danger"}>
                              {ex.grade} ({ex.gpa.toFixed(2)})
                            </Badge>
                            <Link
                              href={`/exams/${ex.examId}/results?classId=${entry.classId}&enrollmentId=${entry.enrollmentId}`}
                              className="text-brand underline"
                            >
                              {t("Result cards")}
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
