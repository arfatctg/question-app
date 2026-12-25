"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  Loader2,
  Pencil,
  Printer,
  QrCode,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useLocale, useT } from "@/i18n/client";
import type { AnswerSheetData, AnswerSheetItem } from "@/lib/ai/answer-sheet";
import {
  generatePaperAnswerSheet,
  generateUploadedAnswerSheet,
  savePaperAnswerSheet,
} from "@/lib/answer-sheet-actions";
import { renderMathInHtml } from "@/lib/math";
import type { PaperForAnswerSheet } from "./page";

function MathText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const html = React.useMemo(() => {
    const escaped = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return renderMathInHtml(escaped);
  }, [text]);

  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

type InstitutionInfo = {
  name: string;
  nameBn: string | null;
  address: string | null;
  logoUrl: string | null;
};

type UploadedEntry = {
  id: string;
  file: File;
  previewUrl: string | null;
};

function labelPick(
  locale: string,
  en: string,
  bn: string | null | undefined,
): string {
  return locale === "bn" && bn?.trim() ? bn.trim() : en;
}

export function AnswerSheetsWorkspace({
  papers: initialPapers,
  institution,
  aiConfigured,
}: {
  papers: PaperForAnswerSheet[];
  institution: InstitutionInfo;
  aiConfigured: boolean;
}) {
  const t = useT();
  const locale = useLocale();

  const [tab, setTab] = React.useState<"paper" | "upload">("paper");

  // --- Tab 1: From Question Paper ---
  const [papers, setPapers] = React.useState<PaperForAnswerSheet[]>(initialPapers);
  const [sessionKey, setSessionKey] = React.useState<string>("");
  const [examId, setExamId] = React.useState<string>("");
  const [classId, setClassId] = React.useState<string>("");
  const [subjectId, setSubjectId] = React.useState<string>("");
  const [paperId, setPaperId] = React.useState<string>("");

  const [paperSheet, setPaperSheet] = React.useState<AnswerSheetData | null>(null);
  const [paperCached, setPaperCached] = React.useState<boolean>(false);
  const [paperBusy, setPaperBusy] = React.useState(false);
  const [paperError, setPaperError] = React.useState<string | null>(null);

  // Derived cascading dropdown options (only items that have >=1 paper)
  const sessions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of papers) {
      if (!map.has(p.sessionKey)) {
        map.set(
          p.sessionKey,
          p.sessionKey === "independent" ? t("Independent") : p.sessionLabel,
        );
      }
    }
    return Array.from(map.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => {
        if (a.key === "independent") return 1;
        if (b.key === "independent") return -1;
        return b.key.localeCompare(a.key);
      });
  }, [papers, t]);

  const exams = React.useMemo(() => {
    if (!sessionKey) return [];
    const map = new Map<string, { id: string; label: string }>();
    for (const p of papers) {
      if (p.sessionKey !== sessionKey) continue;
      if (!map.has(p.examId)) {
        map.set(p.examId, {
          id: p.examId,
          label:
            p.examId === "independent"
              ? t("Independent Papers")
              : labelPick(locale, p.examName, p.examNameBn),
        });
      }
    }
    return Array.from(map.values());
  }, [papers, sessionKey, locale, t]);

  const classes = React.useMemo(() => {
    if (!sessionKey || !examId) return [];
    const map = new Map<string, { id: string; label: string; level: number }>();
    for (const p of papers) {
      if (p.sessionKey !== sessionKey || p.examId !== examId) continue;
      if (!map.has(p.classId)) {
        map.set(p.classId, {
          id: p.classId,
          label: labelPick(locale, p.className, p.classNameBn),
          level: p.classLevel,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.level - b.level);
  }, [papers, sessionKey, examId, locale]);

  const subjects = React.useMemo(() => {
    if (!sessionKey || !examId || !classId) return [];
    const map = new Map<string, { id: string; label: string }>();
    for (const p of papers) {
      if (
        p.sessionKey !== sessionKey ||
        p.examId !== examId ||
        p.classId !== classId
      ) {
        continue;
      }
      if (!map.has(p.subjectId)) {
        const name = labelPick(locale, p.subjectName, p.subjectNameBn);
        map.set(p.subjectId, {
          id: p.subjectId,
          label: p.subjectCode ? `${name} (${p.subjectCode})` : name,
        });
      }
    }
    return Array.from(map.values());
  }, [papers, sessionKey, examId, classId, locale]);

  const filteredPapers = React.useMemo(() => {
    if (!sessionKey || !examId || !classId || !subjectId) return [];
    return papers.filter(
      (p) =>
        p.sessionKey === sessionKey &&
        p.examId === examId &&
        p.classId === classId &&
        p.subjectId === subjectId,
    );
  }, [papers, sessionKey, examId, classId, subjectId]);

  const selectedPaper = React.useMemo(
    () => papers.find((p) => p.id === paperId) ?? null,
    [papers, paperId],
  );
  const [showQuestions, setShowQuestions] = React.useState(false);

  // Sync displayed sheet when paper selection changes
  React.useEffect(() => {
    setPaperError(null);
    setEditing(false);
    if (!selectedPaper) {
      setPaperSheet(null);
      setPaperCached(false);
      return;
    }
    if (selectedPaper.cachedAnswerSheet) {
      setPaperSheet(selectedPaper.cachedAnswerSheet);
      setPaperCached(true);
    } else {
      setPaperSheet(null);
      setPaperCached(false);
    }
  }, [selectedPaper]);

  const handleSessionChange = (val: string) => {
    setSessionKey(val);
    setExamId("");
    setClassId("");
    setSubjectId("");
    setPaperId("");
  };

  const handleExamChange = (val: string) => {
    setExamId(val);
    setClassId("");
    setSubjectId("");
    setPaperId("");
  };

  const handleClassChange = (val: string) => {
    setClassId(val);
    setSubjectId("");
    setPaperId("");
  };

  const handleSubjectChange = (val: string) => {
    setSubjectId(val);
    setPaperId("");
  };

  const handleGenerateFromPaper = async (force = false) => {
    if (!selectedPaper || paperBusy) return;
    setPaperBusy(true);
    setPaperError(null);
    setEditing(false);
    try {
      const res = await generatePaperAnswerSheet({
        paperId: selectedPaper.id,
        force,
      });
      if (!res.ok) {
        setPaperError(res.error);
        return;
      }
      setPaperSheet(res.data);
      setPaperCached(Boolean(res.cached));
      setPapers((prev) =>
        prev.map((p) =>
          p.id === selectedPaper.id
            ? { ...p, cachedAnswerSheet: res.data, isStale: false }
            : p,
        ),
      );
    } catch {
      setPaperError(t("Failed to generate answer sheet."));
    } finally {
      setPaperBusy(false);
    }
  };

  // --- Tab 2: Upload / Scan Paper (Temporary, not stored in DB) ---
  const [uploadTitle, setUploadTitle] = React.useState("");
  const [uploads, setUploads] = React.useState<UploadedEntry[]>([]);
  const [uploadSheet, setUploadSheet] = React.useState<AnswerSheetData | null>(
    null,
  );
  const [uploadBusy, setUploadBusy] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const [qrSession, setQrSession] = React.useState<{
    sessionId: string;
    token: string;
    qrDataUrl: string;
  } | null>(null);
  const seenRemoteRef = React.useRef<Set<string>>(new Set());

  const addFiles = React.useCallback((incoming: File[]) => {
    const next: UploadedEntry[] = incoming.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      previewUrl: file.type.startsWith("image/")
        ? URL.createObjectURL(file)
        : null,
    }));
    setUploads((prev) => [...prev, ...next]);
  }, []);

  const addFilesRef = React.useRef(addFiles);
  addFilesRef.current = addFiles;

  React.useEffect(() => {
    if (tab !== "upload" || !aiConfigured || qrSession) return;
    let cancelled = false;
    fetch("/api/students/scan-session", { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: { sessionId: string; token: string; qrDataUrl: string } | null,
        ) => {
          if (!cancelled && data?.sessionId) {
            setQrSession(data);
          }
        },
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tab, aiConfigured, qrSession]);

  React.useEffect(() => {
    if (tab !== "upload" || !aiConfigured || uploadBusy || !qrSession) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/students/scan-session/${encodeURIComponent(qrSession.sessionId)}?token=${encodeURIComponent(qrSession.token)}`,
          { cache: "no-store" },
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          photos?: { name: string; url: string }[];
        };
        if (cancelled || !Array.isArray(data.photos)) return;
        const fresh = data.photos.filter((p) => !seenRemoteRef.current.has(p.name));
        if (fresh.length === 0) return;

        const fetched: File[] = [];
        for (const p of fresh) {
          seenRemoteRef.current.add(p.name);
          const imgRes = await fetch(p.url, { cache: "no-store" });
          if (!imgRes.ok || cancelled) continue;
          const blob = await imgRes.blob();
          fetched.push(
            new File([blob], p.name, { type: blob.type || "image/jpeg" }),
          );
        }
        if (!cancelled && fetched.length > 0) {
          addFilesRef.current(fetched);
        }
      } catch {
        // Ignore transient polling errors
      }
    };
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tab, aiConfigured, uploadBusy, qrSession]);

  const removeUpload = (id: string) => {
    setUploads((prev) => {
      const target = prev.find((u) => u.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((u) => u.id !== id);
    });
  };

  const handleGenerateFromUpload = async () => {
    if (uploads.length === 0 || uploadBusy) return;
    setUploadBusy(true);
    setUploadError(null);
    setEditing(false);
    try {
      const fd = new FormData();
      if (uploadTitle.trim()) fd.set("title", uploadTitle.trim());
      for (const entry of uploads) {
        fd.append("files", entry.file);
      }
      const res = await generateUploadedAnswerSheet(fd);
      if (!res.ok) {
        setUploadError(res.error);
        return;
      }
      setUploadSheet(res.data);
    } catch {
      setUploadError(t("Failed to generate answer sheet."));
    } finally {
      setUploadBusy(false);
    }
  };

  // --- Shared Edit, Print & PDF Export ---
  const activeSheet = tab === "paper" ? paperSheet : uploadSheet;
  const activeError = tab === "paper" ? paperError : uploadError;
  const activeBusy = tab === "paper" ? paperBusy : uploadBusy;

  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<AnswerSheetData | null>(null);
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [exportingPdf, setExportingPdf] = React.useState(false);

  const startEdit = () => {
    if (!activeSheet) return;
    setDraft(structuredClone(activeSheet));
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraft(null);
    setEditing(false);
  };

  const saveEdit = async () => {
    if (!draft) return;
    if (tab === "paper" && selectedPaper) {
      setSavingEdit(true);
      try {
        const res = await savePaperAnswerSheet({
          paperId: selectedPaper.id,
          data: draft,
        });
        if (!res.ok) {
          setPaperError(res.error);
          return;
        }
        setPaperSheet(res.data);
        setPapers((prev) =>
          prev.map((p) =>
            p.id === selectedPaper.id
              ? { ...p, cachedAnswerSheet: res.data, isStale: false }
              : p,
          ),
        );
        setEditing(false);
        setDraft(null);
      } finally {
        setSavingEdit(false);
      }
    } else {
      setUploadSheet(draft);
      setEditing(false);
      setDraft(null);
    }
  };

  const updateDraftItem = (
    idx: number,
    patch: Partial<AnswerSheetItem>,
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const items = [...prev.items];
      items[idx] = { ...items[idx], ...patch };
      return { ...prev, items };
    });
  };

  const updateDraftSubAnswer = (
    itemIdx: number,
    subIdx: number,
    field: "label" | "answer",
    val: string,
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const items = [...prev.items];
      const subs = [...(items[itemIdx].subAnswers ?? [])];
      subs[subIdx] = { ...subs[subIdx], [field]: val };
      items[itemIdx] = { ...items[itemIdx], subAnswers: subs };
      return { ...prev, items };
    });
  };

  const handleExportPdf = async () => {
    if (!activeSheet || exportingPdf) return;
    setExportingPdf(true);
    try {
      const res = await fetch("/api/answer-sheets/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sheet: activeSheet, showQuestions }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        const msg = err?.error || t("Failed to export PDF.");
        if (tab === "paper") setPaperError(msg);
        else setUploadError(msg);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeSheet.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "answer-sheet"}-answer-sheet.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExportingPdf(false);
    }
  };

  const displayedSheet = editing && draft ? draft : activeSheet;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("Answer Sheets")}
          </h1>
          <p className="text-sm text-slate-500">
            {t(
              "Generate, edit, and print answer keys from your question papers or uploaded pages.",
            )}
          </p>
        </div>

        {/* Mode Tabs */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setTab("paper");
              setEditing(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              tab === "paper"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FileText className="h-4 w-4" />
            {t("From Question Paper")}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("upload");
              setEditing(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              tab === "upload"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Upload className="h-4 w-4" />
            {t("Upload / Scan Paper")}
          </button>
        </div>
      </div>

      {!aiConfigured && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 print:hidden">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {t(
              "Answer sheet generation is not configured yet. Please contact platform admin.",
            )}
          </span>
        </div>
      )}

      {/* Tab 1 Controls: Cascading Dropdowns */}
      {tab === "paper" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
          {papers.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500">
              {t(
                "No question papers created yet. Create a paper first or use Upload / Scan Paper.",
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {/* Session */}
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("Session")}
                  </label>
                  <select
                    value={sessionKey}
                    onChange={(e) => handleSessionChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none"
                  >
                    <option value="">{t("Select session")}</option>
                    {sessions.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Exam */}
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("Exam")}
                  </label>
                  <select
                    value={examId}
                    onChange={(e) => handleExamChange(e.target.value)}
                    disabled={!sessionKey}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">{t("Select exam")}</option>
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Class */}
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("Class")}
                  </label>
                  <select
                    value={classId}
                    onChange={(e) => handleClassChange(e.target.value)}
                    disabled={!examId}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">{t("Select class")}</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Subject */}
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("Subject")}
                  </label>
                  <select
                    value={subjectId}
                    onChange={(e) => handleSubjectChange(e.target.value)}
                    disabled={!classId}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">{t("Select subject")}</option>
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Paper */}
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("Paper")}
                  </label>
                  <select
                    value={paperId}
                    onChange={(e) => setPaperId(e.target.value)}
                    disabled={!subjectId}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">{t("Select paper")}</option>
                    {filteredPapers.map((p) => {
                      const setLabel = labelPick(locale, p.setName ?? "", p.setNameBn);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.title}
                          {setLabel ? ` (${setLabel})` : ""} · {p.paperType}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <div className="text-xs text-slate-500">
                  {selectedPaper ? (
                    <span>
                      {selectedPaper.itemCount} {t("questions")}
                      {selectedPaper.totalMarks != null
                        ? ` · ${selectedPaper.totalMarks} ${t("marks")}`
                        : ""}
                      {selectedPaper.isStale && (
                        <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
                          {t("Paper updated — regenerate to refresh answers")}
                        </span>
                      )}
                      {paperCached && !selectedPaper.isStale && (
                        <span className="ml-2 rounded bg-brand/10 px-2 py-0.5 font-medium text-brand">
                          {t("Saved answer sheet")}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span>{t("Select a paper to generate or view its answer sheet.")}</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!paperSheet ? (
                    <button
                      type="button"
                      disabled={!selectedPaper || paperBusy || !aiConfigured}
                      onClick={() => handleGenerateFromPaper(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {paperBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      {paperBusy
                        ? t("Generating...")
                        : t("Generate Answer Sheet")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!selectedPaper || paperBusy || !aiConfigured}
                      onClick={() => handleGenerateFromPaper(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                      {paperBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="h-4 w-4" />
                      )}
                      {paperBusy ? t("Regenerating...") : t("Regenerate")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2 Controls: Upload / Phone QR Scan */}
      {tab === "upload" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 print:hidden">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {t("Upload Question Paper Images or PDF")}
                </h2>
                <p className="text-xs text-slate-500">
                  {t(
                    "Temporary generation — uploaded papers are not saved to the database.",
                  )}
                </p>
              </div>
            </div>

            <div className="mb-3">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                {t("Paper Title (optional)")}
              </label>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder={t("e.g. Class 9 Mathematics Half Yearly")}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-brand focus:outline-none"
              />
            </div>

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const files = Array.from(e.dataTransfer.files);
                if (files.length > 0) addFiles(files);
              }}
              className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center"
            >
              <Upload className="mb-2 h-6 w-6 text-slate-400" />
              <p className="text-sm text-slate-600">
                {t("Drop question paper images or PDF here")}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                PNG, JPEG, WebP, PDF · {t("up to 10 MB each")}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) addFiles(files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
              >
                {t("Choose Files")}
              </button>
            </div>

            {uploads.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {uploads.map((u, idx) => (
                  <div
                    key={u.id}
                    className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => removeUpload(u.id)}
                      className="absolute right-1 top-1 z-10 rounded-full bg-slate-900/75 p-0.5 text-white hover:bg-red-600"
                      aria-label={t("Remove")}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    {u.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={u.previewUrl}
                        alt={u.file.name}
                        className="h-24 w-full rounded object-cover"
                      />
                    ) : (
                      <div className="flex h-24 items-center justify-center text-xs font-medium text-slate-500">
                        PDF
                      </div>
                    )}
                    <p className="mt-1 truncate text-[11px] text-slate-600">
                      {idx + 1}. {u.file.name}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                disabled={uploads.length === 0 || uploadBusy || !aiConfigured}
                onClick={handleGenerateFromUpload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploadBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {uploadBusy
                  ? t("Generating...")
                  : t("Generate Answer Sheet")}
              </button>
            </div>
          </div>

          {/* Phone Camera QR Upload */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-4 text-center shadow-sm">
            <div className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <QrCode className="h-4 w-4 text-brand" />
              {t("Capture from Phone")}
            </div>
            <p className="mb-3 text-xs text-slate-500">
              {t(
                "Scan this QR code with your phone camera to take photos of the question paper without logging in.",
              )}
            </p>
            {qrSession ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrSession.qrDataUrl}
                alt="QR code for phone capture"
                className="h-40 w-40 rounded-lg border border-slate-200 bg-white p-1"
              />
            ) : (
              <div className="flex h-40 w-40 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-400">
                {aiConfigured ? t("Loading QR...") : t("Unavailable")}
              </div>
            )}
            <p className="mt-2 text-[11px] text-slate-400">
              {t("Photos appear automatically on the left.")}
            </p>
          </div>
        </div>
      )}

      {/* Error Alert */}
      {activeError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 print:hidden">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{activeError}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {activeBusy && !displayedSheet && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-14 text-center shadow-sm print:hidden">
          <Loader2 className="mb-3 h-7 w-7 animate-spin text-brand" />
          <p className="text-sm font-medium text-slate-700">
            {t(
              "We're solving the question paper and preparing the answer sheet...",
            )}
          </p>
        </div>
      )}

      {/* Answer Sheet Viewer / Editor */}
      {displayedSheet && (
        <div className="space-y-3">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm print:hidden">
            <div className="text-xs font-medium text-slate-600">
              {displayedSheet.items.length} {t("answers")}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!editing ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowQuestions((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      showQuestions
                        ? "border-brand bg-brand/10 text-brand"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {showQuestions ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    {showQuestions ? t("Hide Questions") : t("Show Questions")}
                  </button>
                  <button
                    type="button"
                    onClick={startEdit}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {t("Edit")}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {t("Print")}
                  </button>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-brand-foreground hover:bg-brand-700 disabled:opacity-50"
                  >
                    {exportingPdf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileDown className="h-3.5 w-3.5" />
                    )}
                    {exportingPdf ? t("Exporting...") : t("Export PDF")}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    {t("Cancel")}
                  </button>
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={saveEdit}
                    className="inline-flex items-center gap-1 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-foreground hover:bg-brand-700 disabled:opacity-50"
                  >
                    {savingEdit ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    {savingEdit ? t("Saving...") : t("Save Changes")}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Printable Sheet Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm print:border-0 print:p-0 print:shadow-none">
            {/* Sheet Header */}
            <div className="mb-5 border-b-2 border-slate-800 pb-3 text-center">
              <div className="flex items-center justify-center gap-2.5">
                {institution.logoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={institution.logoUrl}
                    alt={institution.name}
                    className="h-9 w-9 rounded object-contain"
                  />
                )}
                <h2 className="text-lg font-bold text-slate-900">
                  {labelPick(locale, institution.name, institution.nameBn)}
                </h2>
              </div>
              {institution.address && (
                <p className="text-xs text-slate-500">{institution.address}</p>
              )}
              <div className="mt-1.5 text-base font-bold text-slate-900">
                {displayedSheet.title} — {t("Answer Sheet")}
              </div>
              {(displayedSheet.subtitle || displayedSheet.totalMarks != null) && (
                <p className="text-xs text-slate-600">
                  {[
                    displayedSheet.subtitle,
                    displayedSheet.totalMarks != null
                      ? `${t("Total Marks")}: ${displayedSheet.totalMarks}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>

            {/* Items */}
            <div className="space-y-4">
              {displayedSheet.items.map((item, idx) => {
                const prevSection =
                  idx > 0 ? displayedSheet.items[idx - 1].section : undefined;
                const showSection =
                  Boolean(item.section) && item.section !== prevSection;

                return (
                  <React.Fragment key={`${item.number}-${idx}`}>
                    {showSection && (
                      <div className="rounded border-l-4 border-brand bg-slate-100 px-3 py-1.5 text-sm font-bold text-slate-900">
                        {item.section}
                      </div>
                    )}

                    <div className="border-b border-slate-100 pb-3 last:border-b-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-baseline gap-2">
                          <span className="font-bold text-slate-900">
                            {item.number}.
                          </span>
                          {editing ? (
                            <input
                              type="text"
                              value={item.questionSummary}
                              onChange={(e) =>
                                updateDraftItem(idx, {
                                  questionSummary: e.target.value,
                                })
                              }
                              className="w-72 rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 sm:w-96"
                              placeholder={t("Question summary")}
                            />
                          ) : (
                            item.questionSummary && (
                              <span className="text-xs font-medium text-slate-500">
                                {item.questionSummary}
                              </span>
                            )
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.questionType && (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {item.questionType}
                            </span>
                          )}
                          {item.marks != null && (
                            <span className="text-xs font-semibold text-slate-700">
                              [{item.marks}]
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Optional full question above answer */}
                      {showQuestions &&
                        (item.questionText || item.questionSummary) && (
                          <div className="mt-2 ml-5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs whitespace-pre-wrap text-slate-700">
                            <MathText
                              text={item.questionText || item.questionSummary}
                            />
                          </div>
                        )}

                      {/* Main answer */}
                      {editing ? (
                        <div className="mt-2 pl-5">
                          <textarea
                            rows={2}
                            value={item.answer}
                            onChange={(e) =>
                              updateDraftItem(idx, { answer: e.target.value })
                            }
                            placeholder={t("Answer")}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 focus:border-brand focus:outline-none"
                          />
                        </div>
                      ) : (
                        item.answer && (
                          <div className="mt-1 whitespace-pre-wrap pl-5 text-sm text-slate-800">
                            <MathText text={item.answer} />
                          </div>
                        )
                      )}

                      {/* Sub-answers */}
                      {item.subAnswers && item.subAnswers.length > 0 && (
                        <div className="mt-2 space-y-2 pl-5">
                          {item.subAnswers.map((sub, subIdx) => (
                            <div
                              key={`${sub.label}-${subIdx}`}
                              className="space-y-1 text-sm"
                            >
                              {!editing && showQuestions && sub.question && (
                                <div className="rounded-md bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
                                  ({sub.label}){" "}
                                  <MathText text={sub.question} />
                                </div>
                              )}
                              <div className="flex items-start gap-2">
                                {editing ? (
                                  <>
                                    <input
                                      type="text"
                                      value={sub.label}
                                      onChange={(e) =>
                                        updateDraftSubAnswer(
                                          idx,
                                          subIdx,
                                          "label",
                                          e.target.value,
                                        )
                                      }
                                      className="w-12 rounded border border-slate-300 px-1.5 py-1 text-center text-xs font-bold"
                                    />
                                    <textarea
                                      rows={2}
                                      value={sub.answer}
                                      onChange={(e) =>
                                        updateDraftSubAnswer(
                                          idx,
                                          subIdx,
                                          "answer",
                                          e.target.value,
                                        )
                                      }
                                      className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
                                    />
                                  </>
                                ) : (
                                  <>
                                    <span className="font-semibold text-slate-900">
                                      ({sub.label})
                                    </span>
                                    <span className="flex-1 whitespace-pre-wrap text-slate-800">
                                      <MathText text={sub.answer} />
                                    </span>
                                    {sub.marks != null && (
                                      <span className="text-xs text-slate-400">
                                        [{sub.marks}]
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Explanation */}
                      {editing ? (
                        <div className="mt-2 pl-5">
                          <input
                            type="text"
                            value={item.explanation ?? ""}
                            onChange={(e) =>
                              updateDraftItem(idx, {
                                explanation: e.target.value || undefined,
                              })
                            }
                            placeholder={t("Optional explanation / note")}
                            className="w-full rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600"
                          />
                        </div>
                      ) : (
                        item.explanation && (
                          <p className="mt-1.5 pl-5 text-xs text-slate-500">
                            <span className="font-semibold">{t("Note")}:</span>{" "}
                            <MathText text={item.explanation} />
                          </p>
                        )
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
