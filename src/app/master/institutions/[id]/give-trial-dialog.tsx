"use client";

import * as React from "react";
import {
  Clock,
  FileText,
  Gift,
  Layers,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { CustomClassSubjectPicker } from "@/components/subscription/custom-class-subject-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { grantCustomTrialAction } from "@/lib/master-actions";
import {
  CLASS_GROUP_KEYS,
  CLASS_GROUP_LABEL,
  type ClassGroupKey,
  type PlanPricingConfig,
  type SubscriptionEntitlements,
} from "@/lib/plan-pricing";
import type { ClassWithSubjects } from "./modular-subscription-dialog";

const DAY_PRESETS = [7, 14, 30] as const;
const LIMIT_PRESETS: Array<{ label: string; value: string }> = [
  { label: "0", value: "0" },
  { label: "5", value: "5" },
  { label: "10", value: "10" },
  { label: "25", value: "25" },
  { label: "Unlimited", value: "" },
];

export function GiveTrialDialog({
  institutionId,
  institutionName,
  institutionEmail,
  pricingConfig,
  classes,
  initialEntitlements,
}: {
  institutionId: string;
  institutionName: string;
  institutionEmail: string | null;
  pricingConfig: PlanPricingConfig;
  classes: ClassWithSubjects[];
  initialEntitlements: SubscriptionEntitlements | null;
}) {
  const [open, setOpen] = React.useState(false);
  const [days, setDays] = React.useState("14");
  const [scopeMode, setScopeMode] = React.useState<"GROUPS" | "CUSTOM">(
    initialEntitlements?.mode === "CUSTOM" ? "CUSTOM" : "GROUPS",
  );
  const [classGroups, setClassGroups] = React.useState<ClassGroupKey[]>(
    initialEntitlements?.classGroups?.length
      ? initialEntitlements.classGroups
      : ["PLAY_5", "SIX_10", "ELEVEN_12"],
  );
  const [allowedClassIds, setAllowedClassIds] = React.useState<string[]>(
    initialEntitlements?.allowedClassIds ?? [],
  );
  const [allowedSubjects, setAllowedSubjects] = React.useState<
    { classId: string; subjectId: string }[]
  >(initialEntitlements?.allowedSubjects ?? []);

  // Limits (empty string = unlimited)
  const [paperLimit, setPaperLimit] = React.useState<string>(
    initialEntitlements?.trialPaperLimit !== undefined
      ? initialEntitlements.trialPaperLimit === null
        ? ""
        : String(initialEntitlements.trialPaperLimit)
      : "10",
  );
  const [scanLimit, setScanLimit] = React.useState<string>(
    initialEntitlements?.trialScanLimit !== undefined
      ? initialEntitlements.trialScanLimit === null
        ? ""
        : String(initialEntitlements.trialScanLimit)
      : "10",
  );

  // Module toggles
  const [resultCardEnabled, setResultCardEnabled] = React.useState<boolean>(
    initialEntitlements?.resultCardEnabled ?? true,
  );
  const [attendanceEnabled, setAttendanceEnabled] = React.useState<boolean>(
    initialEntitlements?.attendanceEnabled ?? true,
  );
  const [answerSheetEnabled, setAnswerSheetEnabled] = React.useState<boolean>(
    initialEntitlements?.answerSheetEnabled ?? true,
  );
  const [autoGenerateEnabled, setAutoGenerateEnabled] = React.useState<boolean>(
    initialEntitlements?.autoGenerateEnabled ?? true,
  );
  const [aiScanEnabled, setAiScanEnabled] = React.useState<boolean>(
    initialEntitlements?.aiScanEnabled ?? true,
  );

  const [notes, setNotes] = React.useState("");
  const [sendEmail, setSendEmail] = React.useState(Boolean(institutionEmail));
  const [pending, startTransition] = React.useTransition();

  function toggleGroup(group: ClassGroupKey) {
    setClassGroups((prev) =>
      prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group],
    );
  }

  function toggleClass(classId: string) {
    setAllowedClassIds((prev) =>
      prev.includes(classId)
        ? prev.filter((id) => id !== classId)
        : [...prev, classId],
    );
    setAllowedSubjects((prev) => prev.filter((s) => s.classId !== classId));
  }

  function toggleSubject(classId: string, subjectId: string) {
    setAllowedSubjects((prev) => {
      const exists = prev.some(
        (s) => s.classId === classId && s.subjectId === subjectId,
      );
      return exists
        ? prev.filter(
            (s) => !(s.classId === classId && s.subjectId === subjectId),
          )
        : [...prev, { classId, subjectId }];
    });
  }

  function parseOptionalLimit(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(n) || n < 0) return 0;
    return n;
  }

  function handleGrant() {
    if (
      scopeMode === "GROUPS" &&
      classGroups.length === 0 &&
      !resultCardEnabled &&
      !attendanceEnabled
    ) {
      toast.error("Select at least one class group or add-on module.");
      return;
    }
    if (
      scopeMode === "CUSTOM" &&
      allowedClassIds.length === 0 &&
      allowedSubjects.length === 0 &&
      !resultCardEnabled &&
      !attendanceEnabled
    ) {
      toast.error("Select at least one class, subject, or add-on module.");
      return;
    }

    startTransition(async () => {
      const res = await grantCustomTrialAction({
        institutionId,
        days: Math.max(1, Number.parseInt(days, 10) || 14),
        scopeMode,
        classGroups,
        allowedClassIds,
        allowedSubjects,
        trialPaperLimit: parseOptionalLimit(paperLimit),
        trialScanLimit: aiScanEnabled ? parseOptionalLimit(scanLimit) : 0,
        resultCardEnabled,
        attendanceEnabled,
        answerSheetEnabled,
        autoGenerateEnabled,
        aiScanEnabled,
        notes,
        sendEmail,
      });
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `Custom ${days}-day trial activated for ${institutionName}.`,
      );
      setOpen(false);
    });
  }

  const parsedPaperLimit = parseOptionalLimit(paperLimit);
  const parsedScanLimit = aiScanEnabled ? parseOptionalLimit(scanLimit) : 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 border-brand/40 text-brand hover:bg-brand-50">
          <Gift className="size-4" />
          Give Custom Trial
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border/60 bg-gradient-to-r from-brand-50/80 via-background to-background px-6 py-4">
          <div className="flex items-center gap-3 pr-8">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand text-brand-foreground shadow-xs">
              <Gift className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold tracking-tight">
                Give Custom Trial — {institutionName}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs">
                Set exact trial duration, accessible classes/subjects, usage
                caps, and enabled modules (৳0 free trial).
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* 1. Trial Duration */}
          <div className="space-y-3 rounded-2xl border border-border/70 bg-surface/40 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <Clock className="size-3.5 text-brand" />
              <span>Trial Duration</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {DAY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDays(String(preset))}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    days === String(preset)
                      ? "bg-brand text-brand-foreground"
                      : "border border-border bg-background text-foreground hover:bg-surface"
                  }`}
                >
                  {preset} days
                </button>
              ))}
              <div className="flex items-center gap-2 pl-1">
                <Label htmlFor="trial-custom-days" className="text-xs">
                  Custom:
                </Label>
                <Input
                  id="trial-custom-days"
                  type="number"
                  min={1}
                  max={365}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="h-9 w-24 bg-background text-sm"
                />
                <span className="text-xs text-muted-foreground">days</span>
              </div>
            </div>
          </div>

          {/* 2. Class & Subject Access */}
          <div className="space-y-3 rounded-2xl border border-border/70 bg-surface/40 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <Layers className="size-3.5 text-brand" />
              <span>Class & Subject Access</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScopeMode("GROUPS")}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  scopeMode === "GROUPS"
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-border/70 bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                Class Groups (Play–5, 6–10, 11–12)
              </button>
              <button
                type="button"
                onClick={() => setScopeMode("CUSTOM")}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  scopeMode === "CUSTOM"
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-border/70 bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                Specific Classes / Subjects
              </button>
            </div>

            {scopeMode === "GROUPS" ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {CLASS_GROUP_KEYS.map((g) => {
                  const checked = classGroups.includes(g);
                  return (
                    <label
                      key={g}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-3 text-sm transition ${
                        checked
                          ? "border-brand bg-brand/5"
                          : "border-border/70 bg-background"
                      }`}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleGroup(g)}
                      />
                      <span className="font-medium">{CLASS_GROUP_LABEL[g]}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl bg-background p-2">
                <CustomClassSubjectPicker
                  classes={classes}
                  pricingConfig={pricingConfig}
                  selectedClassIds={allowedClassIds}
                  selectedSubjects={allowedSubjects}
                  onToggleClass={toggleClass}
                  onToggleSubject={toggleSubject}
                />
              </div>
            )}
          </div>

          {/* 3. Usage Limits */}
          <div className="space-y-3 rounded-2xl border border-border/70 bg-surface/40 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <FileText className="size-3.5 text-brand" />
              <span>Usage Caps (Leave blank for Unlimited)</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="trial-paper-limit" className="text-xs font-semibold">
                  Max Question Papers
                </Label>
                <Input
                  id="trial-paper-limit"
                  type="number"
                  min={0}
                  max={10000}
                  placeholder="Unlimited"
                  value={paperLimit}
                  onChange={(e) => setPaperLimit(e.target.value)}
                  className="bg-background"
                />
                <div className="flex flex-wrap gap-1">
                  {LIMIT_PRESETS.map((p) => (
                    <button
                      key={`paper-${p.label}`}
                      type="button"
                      onClick={() => setPaperLimit(p.value)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                        paperLimit === p.value
                          ? "bg-primary text-primary-foreground"
                          : "bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="trial-scan-limit" className="text-xs font-semibold">
                  Max AI Paper Scans
                </Label>
                <Input
                  id="trial-scan-limit"
                  type="number"
                  min={0}
                  max={10000}
                  placeholder="Unlimited"
                  disabled={!aiScanEnabled}
                  value={aiScanEnabled ? scanLimit : "0"}
                  onChange={(e) => setScanLimit(e.target.value)}
                  className="bg-background"
                />
                <div className="flex flex-wrap gap-1">
                  {LIMIT_PRESETS.map((p) => (
                    <button
                      key={`scan-${p.label}`}
                      type="button"
                      disabled={!aiScanEnabled}
                      onClick={() => setScanLimit(p.value)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition disabled:opacity-40 ${
                        aiScanEnabled && scanLimit === p.value
                          ? "bg-primary text-primary-foreground"
                          : "bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4. Module Access Controls */}
          <div className="space-y-3 rounded-2xl border border-border/70 bg-surface/40 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <ShieldCheck className="size-3.5 text-brand" />
              <span>Allowed Modules & Features</span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/70 bg-background p-3 text-sm">
                <Checkbox
                  checked={autoGenerateEnabled}
                  onCheckedChange={(v) => setAutoGenerateEnabled(v === true)}
                />
                <div>
                  <div className="font-semibold">Auto Generate Paper</div>
                  <div className="text-[11px] text-muted-foreground">
                    One-click paper generation from question bank.
                  </div>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/70 bg-background p-3 text-sm">
                <Checkbox
                  checked={aiScanEnabled}
                  onCheckedChange={(v) => setAiScanEnabled(v === true)}
                />
                <div>
                  <div className="font-semibold">AI Paper Scanner</div>
                  <div className="text-[11px] text-muted-foreground">
                    Scan printed papers / photos with OCR & diagrams.
                  </div>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/70 bg-background p-3 text-sm">
                <Checkbox
                  checked={answerSheetEnabled}
                  onCheckedChange={(v) => setAnswerSheetEnabled(v === true)}
                />
                <div>
                  <div className="font-semibold">Answer Sheet Generator</div>
                  <div className="text-[11px] text-muted-foreground">
                    Generate, edit, and export NCTB model answer sheets.
                  </div>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/70 bg-background p-3 text-sm">
                <Checkbox
                  checked={resultCardEnabled}
                  onCheckedChange={(v) => setResultCardEnabled(v === true)}
                />
                <div>
                  <div className="font-semibold">Result Card Module</div>
                  <div className="text-[11px] text-muted-foreground">
                    Students, Admit Cards, Marks Entry, Results & Promotion.
                  </div>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/70 bg-background p-3 text-sm">
                <Checkbox
                  checked={attendanceEnabled}
                  onCheckedChange={(v) => setAttendanceEnabled(v === true)}
                />
                <div>
                  <div className="font-semibold">Attendance Module</div>
                  <div className="text-[11px] text-muted-foreground">
                    Daily class & section roll-call with quick absent entry.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Notes & Notification */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trial-notes" className="text-xs font-semibold">
                Internal Notes
              </Label>
              <Input
                id="trial-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Demo trial for Principal review"
              />
            </div>
            <div className="flex items-end">
              <label className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-border/70 bg-surface/40 px-3.5 py-2.5 text-xs">
                <Checkbox
                  checked={sendEmail}
                  disabled={!institutionEmail}
                  onCheckedChange={(v) => setSendEmail(v === true)}
                />
                <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">
                  {institutionEmail
                    ? `Email ${institutionEmail}`
                    : "No contact email on institution"}
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-background/95 px-6 py-4 backdrop-blur">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-800">
              <Sparkles className="size-3" />
              {days || 14}d Free Trial (৳0)
            </span>
            <span>·</span>
            <span>
              {parsedPaperLimit === null ? "∞" : parsedPaperLimit} papers
            </span>
            <span>·</span>
            <span>
              {parsedScanLimit === null ? "∞" : parsedScanLimit} scans
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="brand"
              onClick={handleGrant}
              disabled={pending}
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Start Custom Trial
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
