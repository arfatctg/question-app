"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRightLeft,
  ArrowUpRight,
  Camera,
  Download,
  History,
  Loader2,
  Pencil,
  Plus,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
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
  extractStudentsFromScanSession,
  getStudentHistory,
  setStudentStatus,
  updateStudentAndEnrollment,
  uploadStudentPhoto,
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
    fatherName: string | null;
    fatherNameBn: string | null;
    motherName: string | null;
    motherNameBn: string | null;
    guardianName: string | null;
    guardianNameBn: string | null;
    dateOfBirth: string | null;
    phone: string | null;
    address: string | null;
    addressBn: string | null;
    bloodGroup: string | null;
    photoUrl: string | null;
    status: "ACTIVE" | "INACTIVE" | "TRANSFERRED";
    statusNote: string | null;
  };
};

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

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
      fatherName: parts[3]?.trim() || undefined,
      motherName: parts[4]?.trim() || undefined,
      guardianName: parts[5]?.trim() || undefined,
      phone: parts[6]?.trim() || undefined,
      bloodGroup: parts[7]?.trim() || undefined,
      studentCode: parts[8]?.trim() || undefined,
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
  const [formFather, setFormFather] = React.useState("");
  const [formFatherBn, setFormFatherBn] = React.useState("");
  const [formMother, setFormMother] = React.useState("");
  const [formMotherBn, setFormMotherBn] = React.useState("");
  const [formGuardian, setFormGuardian] = React.useState("");
  const [formGuardianBn, setFormGuardianBn] = React.useState("");
  const [formDob, setFormDob] = React.useState("");
  const [formPhone, setFormPhone] = React.useState("");
  const [formAddress, setFormAddress] = React.useState("");
  const [formAddressBn, setFormAddressBn] = React.useState("");
  const [formBloodGroup, setFormBloodGroup] = React.useState("");
  const [formPhotoUrl, setFormPhotoUrl] = React.useState("");
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  // Bulk import state
  const [bulkMode, setBulkMode] = React.useState<"csv" | "scan">("csv");
  const [bulkClassId, setBulkClassId] = React.useState(
    selectedClassId || classes[0]?.id || "",
  );
  const [bulkSection, setBulkSection] = React.useState(selectedSection);
  const [bulkText, setBulkText] = React.useState("");
  const parsedBulk = React.useMemo(() => parseCsvStudents(bulkText), [bulkText]);

  // Scan / Phone QR bulk import state
  const [scanSession, setScanSession] = React.useState<{
    sessionId: string;
    token: string;
    qrDataUrl: string;
  } | null>(null);
  const [scanPhotos, setScanPhotos] = React.useState<{ name: string; url: string }[]>([]);
  const [dragPhotoFrom, setDragPhotoFrom] = React.useState<number | null>(null);
  const [uploadingScan, setUploadingScan] = React.useState(false);
  const [extractingScan, setExtractingScan] = React.useState(false);
  const [scannedRows, setScannedRows] = React.useState<BulkStudentRow[]>([]);

  React.useEffect(() => {
    if (!bulkOpen || bulkMode !== "scan") return;
    let cancelled = false;
    if (!scanSession) {
      fetch("/api/students/scan-session", { method: "POST" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { sessionId: string; token: string; qrDataUrl: string } | null) => {
          if (!cancelled && data?.sessionId) {
            setScanSession(data);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [bulkOpen, bulkMode, scanSession]);

  React.useEffect(() => {
    if (!bulkOpen || bulkMode !== "scan" || !scanSession) return;
    let cancelled = false;
    const poll = () => {
      fetch(
        `/api/students/scan-session/${encodeURIComponent(scanSession.sessionId)}?token=${encodeURIComponent(scanSession.token)}`,
        { cache: "no-store" },
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { photos?: { name: string; url: string }[] } | null) => {
          if (!cancelled && Array.isArray(data?.photos)) {
            const incoming = data.photos;
            setScanPhotos((prev) => {
              const incomingMap = new Map(incoming.map((p) => [p.name, p]));
              const kept = prev.filter((p) => incomingMap.has(p.name));
              const keptSet = new Set(kept.map((p) => p.name));
              const added = incoming.filter((p) => !keptSet.has(p.name));
              return [...kept, ...added];
            });
          }
        })
        .catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [bulkOpen, bulkMode, scanSession]);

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
    setFormFather("");
    setFormFatherBn("");
    setFormMother("");
    setFormMotherBn("");
    setFormGuardian("");
    setFormGuardianBn("");
    setFormDob("");
    setFormPhone("");
    setFormAddress("");
    setFormAddressBn("");
    setFormBloodGroup("");
    setFormPhotoUrl("");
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
    setFormFather(row.student.fatherName ?? "");
    setFormFatherBn(row.student.fatherNameBn ?? "");
    setFormMother(row.student.motherName ?? "");
    setFormMotherBn(row.student.motherNameBn ?? "");
    setFormGuardian(row.student.guardianName ?? "");
    setFormGuardianBn(row.student.guardianNameBn ?? "");
    setFormDob(row.student.dateOfBirth ?? "");
    setFormPhone(row.student.phone ?? "");
    setFormAddress(row.student.address ?? "");
    setFormAddressBn(row.student.addressBn ?? "");
    setFormBloodGroup(row.student.bloodGroup ?? "");
    setFormPhotoUrl(row.student.photoUrl ?? "");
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
          fatherName: formFather,
          fatherNameBn: formFatherBn,
          motherName: formMother,
          motherNameBn: formMotherBn,
          guardianName: formGuardian,
          guardianNameBn: formGuardianBn,
          dateOfBirth: formDob || undefined,
          phone: formPhone,
          address: formAddress,
          addressBn: formAddressBn,
          bloodGroup: formBloodGroup,
          photoUrl: formPhotoUrl,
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
          fatherName: formFather,
          fatherNameBn: formFatherBn,
          motherName: formMother,
          motherNameBn: formMotherBn,
          guardianName: formGuardian,
          guardianNameBn: formGuardianBn,
          dateOfBirth: formDob || undefined,
          phone: formPhone,
          address: formAddress,
          addressBn: formAddressBn,
          bloodGroup: formBloodGroup,
          photoUrl: formPhotoUrl || undefined,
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
    const rowsToImport = bulkMode === "scan" ? scannedRows : parsedBulk;
    if (rowsToImport.length === 0) return;
    setBusy(true);
    try {
      const res = await bulkImportStudents({
        academicYear: selectedYear,
        classId: bulkClassId,
        section: bulkSection,
        rows: rowsToImport,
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
      setScannedRows([]);
      setScanPhotos([]);
      setScanSession(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleScanFilesUpload(files: FileList | null) {
    if (!files || files.length === 0 || !scanSession) return;
    setUploadingScan(true);
    try {
      const formData = new FormData();
      for (const f of Array.from(files)) formData.append("files", f);
      const res = await fetch(
        `/api/students/scan-session/${encodeURIComponent(scanSession.sessionId)}?token=${encodeURIComponent(scanSession.token)}`,
        { method: "POST", body: formData },
      );
      if (res.ok) {
        const pollRes = await fetch(
          `/api/students/scan-session/${encodeURIComponent(scanSession.sessionId)}?token=${encodeURIComponent(scanSession.token)}`,
        );
        if (pollRes.ok) {
          const data = (await pollRes.json()) as {
            photos?: { name: string; url: string }[];
          };
          if (Array.isArray(data.photos)) {
            const incoming = data.photos;
            setScanPhotos((prev) => {
              const incomingMap = new Map(incoming.map((p) => [p.name, p]));
              const kept = prev.filter((p) => incomingMap.has(p.name));
              const keptSet = new Set(kept.map((p) => p.name));
              const added = incoming.filter((p) => !keptSet.has(p.name));
              return [...kept, ...added];
            });
          }
        }
      }
    } finally {
      setUploadingScan(false);
    }
  }

  async function removeScanPhoto(name: string) {
    if (!scanSession) return;
    setScanPhotos((prev) => prev.filter((p) => p.name !== name));
    await fetch(
      `/api/students/scan-session/${encodeURIComponent(scanSession.sessionId)}?token=${encodeURIComponent(scanSession.token)}&file=${encodeURIComponent(name)}`,
      { method: "DELETE" },
    ).catch(() => undefined);
  }

  function moveScanPhoto(from: number, to: number) {
    if (from === to || from < 0 || to < 0) return;
    setScanPhotos((prev) => {
      if (from >= prev.length || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  async function handleExtractScan() {
    if (!scanSession) return;
    setExtractingScan(true);
    try {
      const res = await extractStudentsFromScanSession({
        sessionId: scanSession.sessionId,
        token: scanSession.token,
        fileNames: scanPhotos.map((p) => p.name),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setScannedRows(res.students);
    } finally {
      setExtractingScan(false);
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
      "Roll,Name,Bengali Name,Father Name,Mother Name,Guardian,Phone,Blood Group,Student ID\n1,Rahim Uddin,রহিম উদ্দিন,Karim Uddin,Rahima Begum,Karim Uddin,01711000001,O+,\n2,Fatema Akter,ফাতেমা আক্তার,Jamal Mia,Salma Begum,Jamal Mia,01711000002,A+,\n";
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
                        <div className="flex items-center gap-2.5">
                          {row.student.photoUrl ? (
                            <img
                              src={row.student.photoUrl}
                              alt=""
                              className="size-8 shrink-0 rounded-full object-cover"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <p className="font-medium">
                              {row.student.name}
                              {row.student.bloodGroup ? (
                                <Badge variant="outline" className="ml-1.5 text-[10px]">
                                  {row.student.bloodGroup}
                                </Badge>
                              ) : null}
                            </p>
                            {row.student.nameBn ? (
                              <p className="font-bengali text-xs text-muted-foreground">
                                {row.student.nameBn}
                              </p>
                            ) : null}
                          </div>
                        </div>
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
        <DialogContent className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-0 overflow-hidden rounded-xl border border-border/80 p-0">
          <DialogHeader className="shrink-0 border-b border-border/60 px-6 py-4">
            <DialogTitle className="text-base font-semibold">
              {editing ? t("Edit student") : t("Add student")} ({selectedYear})
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={saveStudent} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">{t("Class")}</span>
                  <select
                    value={formClassId}
                    onChange={(e) => setFormClassId(e.target.value)}
                    required
                    className="h-9 rounded-lg border border-border/80 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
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
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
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
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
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
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Bengali name")}
                  </span>
                  <Input
                    value={formNameBn}
                    onChange={(e) => setFormNameBn(e.target.value)}
                    className="font-bengali h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Father name")}
                  </span>
                  <Input
                    value={formFather}
                    onChange={(e) => setFormFather(e.target.value)}
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Father name (Bangla)")}
                  </span>
                  <Input
                    value={formFatherBn}
                    onChange={(e) => setFormFatherBn(e.target.value)}
                    className="font-bengali h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Mother name")}
                  </span>
                  <Input
                    value={formMother}
                    onChange={(e) => setFormMother(e.target.value)}
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Mother name (Bangla)")}
                  </span>
                  <Input
                    value={formMotherBn}
                    onChange={(e) => setFormMotherBn(e.target.value)}
                    className="font-bengali h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Guardian name")}
                  </span>
                  <Input
                    value={formGuardian}
                    onChange={(e) => setFormGuardian(e.target.value)}
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Guardian name (Bangla)")}
                  </span>
                  <Input
                    value={formGuardianBn}
                    onChange={(e) => setFormGuardianBn(e.target.value)}
                    className="font-bengali h-9 rounded-lg border-border/80 bg-background px-3"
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
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Date of birth")}
                  </span>
                  <Input
                    type="date"
                    value={formDob}
                    onChange={(e) => setFormDob(e.target.value)}
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Phone")}
                  </span>
                  <Input
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Address")}
                  </span>
                  <Input
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    className="h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Address (Bangla)")}
                  </span>
                  <Input
                    value={formAddressBn}
                    onChange={(e) => setFormAddressBn(e.target.value)}
                    className="font-bengali h-9 rounded-lg border-border/80 bg-background px-3"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Blood group")}
                  </span>
                  <select
                    value={formBloodGroup}
                    onChange={(e) => setFormBloodGroup(e.target.value)}
                    className="h-9 rounded-lg border border-border/80 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
                  >
                    <option value="">—</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-col gap-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t("Photo")}
                  </span>
                  <div className="flex h-9 items-center gap-2 rounded-lg border border-border/80 bg-background px-2.5">
                    {formPhotoUrl ? (
                      <img
                        src={formPhotoUrl}
                        alt=""
                        className="size-6 rounded-md object-cover"
                      />
                    ) : null}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingPhoto}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingPhoto(true);
                        try {
                          const fd = new FormData();
                          fd.append("file", file);
                          const res = await uploadStudentPhoto(fd);
                          if (!res.ok) {
                            toast.error(res.error);
                            return;
                          }
                          setFormPhotoUrl(res.url);
                        } finally {
                          setUploadingPhoto(false);
                        }
                      }}
                      className="min-w-0 flex-1 text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
            <DialogFooter className="sticky bottom-0 z-10 shrink-0 border-t border-border/60 bg-background px-6 py-3.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
                className="rounded-lg"
              >
                {t("Cancel")}
              </Button>
              <Button
                type="submit"
                variant="brand"
                disabled={busy}
                className="rounded-lg"
              >
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t("Save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk Import Dialog */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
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
            <div className="inline-flex h-10 w-fit items-center rounded-full bg-surface p-1">
              <button
                type="button"
                onClick={() => setBulkMode("csv")}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                  bulkMode === "csv"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("CSV / Excel")}
              </button>
              <button
                type="button"
                onClick={() => setBulkMode("scan")}
                className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition ${
                  bulkMode === "scan"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ScanLine className="size-3.5" />
                {t("Scan list")}
              </button>
            </div>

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

            {bulkMode === "csv" ? (
              <>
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
                  placeholder={"1, Rahim Uddin, রহিম উদ্দিন, Karim Uddin, Rahima Begum, Karim Uddin, 01711000001, O+\n2, Fatema Akter, ফাতেমা আক্তার, Jamal Mia, Salma Begum, Jamal Mia, 01711000002, A+"}
                />
              </>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border/70 bg-surface/50 p-4">
                    <div>
                      <p className="text-sm font-semibold">{t("Take or choose photos")}</p>
                      <p className="text-xs text-muted-foreground">
                        {t("Scan this QR code with your phone to take photos of the student list.")}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-white px-4 py-2 text-xs font-medium hover:bg-surface">
                        {uploadingScan ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Upload className="size-3.5" />
                        )}
                        <span>{t("Take or choose photos")}</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => void handleScanFilesUpload(e.target.files)}
                        />
                      </label>
                      <Button
                        type="button"
                        variant="brand"
                        size="sm"
                        disabled={extractingScan || scanPhotos.length === 0}
                        onClick={handleExtractScan}
                      >
                        {extractingScan ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="size-3.5" />
                        )}
                        {extractingScan ? t("Extracting…") : t("Extract with AI")}
                      </Button>
                      <Button asChild type="button" variant="ghost" size="sm">
                        <a
                          href={`/api/students/scan-form-pdf?classId=${encodeURIComponent(bulkClassId)}&section=${encodeURIComponent(bulkSection)}`}
                        >
                          <Download className="size-3.5" />
                          {t("Download form")}
                        </a>
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col items-center justify-center rounded-2xl border border-border/70 bg-white p-3">
                    {scanSession?.qrDataUrl ? (
                      <>
                        <img
                          src={scanSession.qrDataUrl}
                          alt="QR"
                          className="size-28"
                        />
                        <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                          <Camera className="size-3" />
                          {t("Phone camera")}
                        </span>
                      </>
                    ) : (
                      <Loader2 className="size-6 animate-spin text-muted-foreground" />
                    )}
                  </div>
                </div>

                {scanPhotos.length === 0 ? (
                  <p className="rounded-xl bg-surface/60 py-4 text-center text-xs text-muted-foreground">
                    {t("No photos uploaded yet.")}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {scanPhotos.map((p, index) => (
                      <div
                        key={p.name}
                        draggable
                        onDragStart={() => setDragPhotoFrom(index)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (dragPhotoFrom !== null) {
                            moveScanPhoto(dragPhotoFrom, index);
                            setDragPhotoFrom(null);
                          }
                        }}
                        onDragEnd={() => setDragPhotoFrom(null)}
                        className="group relative cursor-grab active:cursor-grabbing"
                      >
                        <img
                          src={p.url}
                          alt={p.name}
                          className="h-24 w-20 rounded-xl border border-border object-cover shadow-xs"
                        />
                        <span className="absolute bottom-1 left-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                          {index + 1}
                        </span>
                        <button
                          type="button"
                          aria-label={t("Remove")}
                          onClick={() => void removeScanPhoto(p.name)}
                          className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-destructive text-white shadow-sm transition hover:opacity-90"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {scannedRows.length > 0 ? (
                  <div className="max-h-72 overflow-auto rounded-2xl border border-border/70">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 z-10 border-b border-border/60 bg-surface text-muted-foreground">
                        <tr>
                          <th className="px-2 py-2">{t("Roll")}</th>
                          <th className="px-2 py-2">{t("Student name")}</th>
                          <th className="px-2 py-2">{t("Bengali name")}</th>
                          <th className="px-2 py-2">{t("Father name")}</th>
                          <th className="px-2 py-2">{t("Father name (Bangla)")}</th>
                          <th className="px-2 py-2">{t("Mother name")}</th>
                          <th className="px-2 py-2">{t("Mother name (Bangla)")}</th>
                          <th className="px-2 py-2">{t("Guardian name")}</th>
                          <th className="px-2 py-2">{t("Guardian name (Bangla)")}</th>
                          <th className="px-2 py-2">{t("Date of birth")}</th>
                          <th className="px-2 py-2">{t("Blood group")}</th>
                          <th className="px-2 py-2">{t("Phone")}</th>
                          <th className="px-2 py-2">{t("Address")}</th>
                          <th className="px-2 py-2">{t("Address (Bangla)")}</th>
                          <th className="px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {scannedRows.map((row, idx) => (
                          <tr key={idx}>
                            <td className="px-2 py-1.5">
                              <Input
                                type="number"
                                min={1}
                                value={row.rollNumber}
                                onChange={(e) => {
                                  const val = Number.parseInt(e.target.value, 10) || 1;
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, rollNumber: val } : r,
                                    ),
                                  );
                                }}
                                className="h-7 w-14 px-1.5 text-center"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.name}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, name: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 min-w-28 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.nameBn ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, nameBn: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="font-bengali h-7 min-w-28 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.fatherName ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, fatherName: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 min-w-28 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.fatherNameBn ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, fatherNameBn: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="font-bengali h-7 min-w-28 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.motherName ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, motherName: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 min-w-24 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.motherNameBn ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, motherNameBn: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="font-bengali h-7 min-w-24 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.guardianName ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, guardianName: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 min-w-24 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.guardianNameBn ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, guardianNameBn: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="font-bengali h-7 min-w-24 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                type="date"
                                value={row.dateOfBirth ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, dateOfBirth: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 min-w-28 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.bloodGroup ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, bloodGroup: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 w-16 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.phone ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, phone: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 min-w-24 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.address ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, address: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="h-7 min-w-28 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Input
                                value={row.addressBn ?? ""}
                                onChange={(e) =>
                                  setScannedRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, addressBn: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="font-bengali h-7 min-w-28 px-2"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() =>
                                  setScannedRows((prev) =>
                                    prev.filter((_, i) => i !== idx),
                                  )
                                }
                              >
                                <Trash2 className="size-3.5 text-destructive" />
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            )}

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
                disabled={
                  busy ||
                  (bulkMode === "scan"
                    ? scannedRows.length === 0
                    : parsedBulk.length === 0)
                }
                onClick={handleBulkImport}
              >
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t("Import {count} students", {
                  count:
                    bulkMode === "scan"
                      ? scannedRows.length
                      : parsedBulk.length,
                })}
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
