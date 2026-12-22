"use client";

import * as React from "react";
import { Eye, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MathText } from "@/components/ui/math-text";
import { VerticalMath } from "@/components/questions/vertical-math";
import { WritingGridView } from "@/components/questions/writing-grid";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/i18n/client";
import type { SectionTypeOption } from "@/lib/group-kinds";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  deletePrimarySection,
  listPrimarySections,
  loadPrimarySection,
  setPrimarySectionStatus,
  type PrimarySectionRow,
  type PrimarySectionScope,
} from "@/lib/primary-section-actions";
import { PrimarySectionDialog } from "./primary-section-dialog";

export type PrimaryClass = {
  id: string;
  name: string;
  nameBn: string | null;
  level: number;
};

type Subject = {
  classSubjectId: string;
  id: string;
  name: string;
  nameBn: string;
};

type Chapter = { id: string; title: string; titleBn: string | null };

type LinkedSection = PrimarySectionRow & { classId: string; subjectId: string };

type DialogState = {
  type: SectionTypeOption;
  editing: PrimarySectionRow | null;
  readOnly: boolean;
  append: boolean;
};

function plainPreview(value: string | undefined) {
  if (!value) return "";
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function PrimarySectionWorkspace({
  scope,
  classes,
  sectionTypes,
  taxonomyApi,
  initialSectionId,
  mode = "all",
}: {
  scope: PrimarySectionScope;
  classes: PrimaryClass[];
  sectionTypes: SectionTypeOption[];
  taxonomyApi: string;
  initialSectionId?: string | null;
  mode?: "add" | "all";
}) {
  const t = useT();
  const [classId, setClassId] = React.useState(classes[0]?.id ?? "");
  const [subjects, setSubjects] = React.useState<Subject[]>([]);
  const [subjectId, setSubjectId] = React.useState("");
  const [loadingSubjects, setLoadingSubjects] = React.useState(false);
  const [chapters, setChapters] = React.useState<Chapter[]>([]);
  const [sections, setSections] = React.useState<PrimarySectionRow[]>([]);
  const [loadingSections, setLoadingSections] = React.useState(false);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [dialog, setDialog] = React.useState<DialogState | null>(null);
  const [pendingInitial, setPendingInitial] = React.useState<LinkedSection | null>(
    null,
  );
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const selectedClass = classes.find((entry) => entry.id === classId) ?? null;
  const selectedSubject =
    subjects.find((entry) => entry.id === subjectId) ?? null;
  const offeredTypes = React.useMemo(
    () =>
      selectedClass && selectedSubject
        ? sectionTypes.filter(
            (type) =>
              type.isActive &&
              type.targets.some(
                (target) =>
                  target.level === selectedClass.level &&
                  target.subjectId === selectedSubject.id,
              ),
          )
        : [],
    [sectionTypes, selectedClass, selectedSubject],
  );

  // Deep link (?sectionId=…): load the section, then align class and subject with it.
  React.useEffect(() => {
    if (!initialSectionId) return;
    let cancelled = false;
    loadPrimarySection({ scope, id: initialSectionId })
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setClassId(result.section.classId);
        setPendingInitial(result.section);
      })
      .catch(() => {
        if (!cancelled) toast.error(t("Could not reach the server."));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSectionId, scope]);

  React.useEffect(() => {
    if (!classId) {
      setSubjects([]);
      return;
    }
    let cancelled = false;
    setLoadingSubjects(true);
    setSubjects([]);
    setSubjectId("");
    fetch(`${taxonomyApi}?classId=${encodeURIComponent(classId)}`)
      .then((response) => response.json())
      .then((data: { subjects?: Subject[] }) => {
        if (!cancelled) setSubjects(data.subjects ?? []);
      })
      .catch(() => {
        if (!cancelled) toast.error(t("Could not load the subjects."));
      })
      .finally(() => {
        if (!cancelled) setLoadingSubjects(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, taxonomyApi]);

  React.useEffect(() => {
    if (!selectedSubject) {
      setChapters([]);
      return;
    }
    let cancelled = false;
    fetch(
      `${taxonomyApi}?classSubjectId=${encodeURIComponent(selectedSubject.classSubjectId)}`,
    )
      .then((response) => response.json())
      .then((data: { chapters?: Chapter[] }) => {
        if (!cancelled) setChapters(data.chapters ?? []);
      })
      .catch(() => {
        if (!cancelled) setChapters([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSubject, taxonomyApi]);

  React.useEffect(() => {
    if (!pendingInitial) return;
    if (!subjects.some((entry) => entry.id === pendingInitial.subjectId)) return;
    setSubjectId(pendingInitial.subjectId);
    const type = sectionTypes.find(
      (entry) => entry.key === pendingInitial.payload.groupKind,
    );
    if (type) setDialog({ type, editing: pendingInitial, readOnly: false, append: false });
    setPendingInitial(null);
  }, [pendingInitial, subjects, sectionTypes]);

  React.useEffect(() => {
    if (!classId || !subjectId) {
      setSections([]);
      return;
    }
    let cancelled = false;
    setLoadingSections(true);
    listPrimarySections({ scope, classId, subjectId })
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setSections(result.sections);
      })
      .catch(() => {
        if (!cancelled) toast.error(t("Could not load the saved sections."));
      })
      .finally(() => {
        if (!cancelled) setLoadingSections(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, classId, subjectId, reloadKey]);

  function typeFor(section: PrimarySectionRow) {
    return sectionTypes.find((entry) => entry.key === section.payload.groupKind) ?? null;
  }

  function sectionLabel(section: PrimarySectionRow) {
    const type = typeFor(section);
    return {
      bn: section.payload.labelBn || type?.labelBn || section.payload.groupKind,
      en: section.payload.label || type?.label || section.payload.groupKind,
    };
  }

  function openSection(
    type: SectionTypeOption,
    section: PrimarySectionRow | null,
    readOnly = false,
    append = false,
  ) {
    setDialog({ type, editing: section, readOnly, append });
  }

  function handleSaved(saved: PrimarySectionRow) {
    setSections((prev) => {
      const exists = prev.some((entry) => entry.id === saved.id);
      return exists
        ? prev.map((entry) => (entry.id === saved.id ? saved : entry))
        : [saved, ...prev];
    });
    // Re-read the merged section: a long save is stored as several rows.
    setReloadKey((value) => value + 1);
  }

  async function removeSection(section: PrimarySectionRow) {
    if (!window.confirm(t("Delete this section? This cannot be undone."))) return;
    setBusyId(section.id);
    try {
      const result = await deletePrimarySection({ scope, id: section.id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSections((prev) => prev.filter((entry) => entry.id !== section.id));
      toast.success(t("Section deleted."));
    } catch {
      toast.error(t("Could not reach the server."));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleStatus(section: PrimarySectionRow) {
    const next = section.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    setBusyId(section.id);
    try {
      const result = await setPrimarySectionStatus({ id: section.id, status: next });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSections((prev) =>
        prev.map((entry) =>
          entry.id === section.id ? { ...entry, status: next } : entry,
        ),
      );
      toast.success(
        next === "PUBLISHED" ? t("Section published.") : t("Section moved to draft."),
      );
    } catch {
      toast.error(t("Could not reach the server."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card className="grid min-w-0 gap-3 p-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{t("Class")}</span>
          <Select
            value={classId || undefined}
            onValueChange={(value) => {
              setPendingInitial(null);
              setClassId(value);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder={t("Choose a class")} />
            </SelectTrigger>
            <SelectContent>
              {classes.map((classroom) => (
                <SelectItem key={classroom.id} value={classroom.id}>
                  <span className="font-bengali">{classroom.nameBn}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {classroom.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{t("Subject")}</span>
          <Select
            value={subjectId || undefined}
            onValueChange={setSubjectId}
            disabled={loadingSubjects || subjects.length === 0}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={loadingSubjects ? t("Loading…") : t("Choose a subject")}
              />
            </SelectTrigger>
            <SelectContent>
              {subjects.map((subject) => (
                <SelectItem key={subject.id} value={subject.id}>
                  <span className="font-bengali">{subject.nameBn}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {subject.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {!selectedSubject ? (
        <p className="rounded-2xl bg-surface px-4 py-6 text-center text-sm text-muted-foreground">
          {t("Choose a class and a subject to see its primary sections.")}
        </p>
      ) : (
        <>
          {mode === "all" ? (
            <Card className="min-w-0 gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-medium">{t("Saved sections")}</h3>
                  <p className="text-xs text-muted-foreground">
                    {t("View, edit or delete the sections saved for this class and subject.")}
                  </p>
                </div>
                {loadingSections ? (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                ) : null}
              </div>
              {sections.length === 0 && !loadingSections ? (
                <p className="rounded-xl bg-surface/60 px-4 py-6 text-center text-sm text-muted-foreground">
                  {t("No sections saved for this class and subject yet.")}
                </p>
              ) : (
                <div className="grid min-w-0 gap-3">
                  {sections.map((section) => {
                    const label = sectionLabel(section);
                    const type = typeFor(section);
                    const busy = busyId === section.id;
                    const chooseCount =
                      section.payload.choose ?? section.payload.items.length;
                    const previewItems = section.payload.items.slice(0, 3);
                    const remainingCount =
                      section.payload.items.length - previewItems.length;

                    return (
                      <div
                        key={section.id}
                        className="flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-border/60 bg-background p-4 transition hover:border-border"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="font-bengali text-base font-semibold">
                                {label.bn}
                              </h4>
                              <Badge
                                variant={
                                  section.status === "PUBLISHED" ? "success" : "muted"
                                }
                              >
                                {section.status === "PUBLISHED"
                                  ? t("Published")
                                  : t("Draft")}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {label.en} ·{" "}
                              {t("{count} items", {
                                count: section.payload.items.length,
                              })}{" "}
                              ·{" "}
                              {t("{count} answers × {marks} each = {total} marks", {
                                count: toBengaliDigits(chooseCount),
                                marks: toBengaliDigits(section.payload.perItemMarks),
                                total: toBengaliDigits(section.marks),
                              })}
                            </p>
                            {section.payload.instruction ? (
                              <p className="font-bengali text-xs text-foreground/80">
                                {section.payload.instruction}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => type && openSection(type, section, true)}
                              disabled={!type}
                            >
                              <Eye />
                              {t("View")}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => type && openSection(type, section)}
                              disabled={!type || busy}
                            >
                              <Pencil />
                              {t("Edit")}
                            </Button>
                            {scope === "master" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => toggleStatus(section)}
                                disabled={busy}
                              >
                                {section.status === "PUBLISHED"
                                  ? t("Unpublish")
                                  : t("Publish")}
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => removeSection(section)}
                              disabled={busy}
                            >
                              {busy ? (
                                <Loader2 className="animate-spin" />
                              ) : (
                                <Trash2 />
                              )}
                              {t("Delete")}
                            </Button>
                          </div>
                        </div>

                        {previewItems.length > 0 ? (
                          <div className="min-w-0 space-y-1.5 overflow-hidden rounded-xl bg-surface/60 px-3.5 py-2.5 text-sm">
                            {previewItems.map((item, idx) => {
                              const promptText = plainPreview(item.prompt);
                              const answerText = plainPreview(item.answer);
                              return (
                                <div
                                  key={`${section.id}-preview-${idx}`}
                                  className="flex min-w-0 items-baseline gap-2 text-foreground/90"
                                >
                                  <span className="font-bengali shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                                    {toBengaliDigits(idx + 1)}.
                                  </span>
                                  <div className="min-w-0 flex-1 break-words">
                                    {item.verticalMath ? (
                                      <span className="inline-flex items-start gap-2">
                                        <VerticalMath data={item.verticalMath} compact />
                                        {answerText ? (
                                          <span className="text-xs text-muted-foreground">
                                            — <MathText text={answerText} />
                                          </span>
                                        ) : null}
                                      </span>
                                    ) : (
                                      <div className="line-clamp-1">
                                        <MathText text={promptText} />
                                        {answerText ? (
                                          <span className="ml-2 text-xs text-muted-foreground">
                                            — <MathText text={answerText} />
                                          </span>
                                        ) : null}
                                      </div>
                                    )}
                                    {item.writingGrid ? (
                                      <div className="mt-1">
                                        <WritingGridView
                                          data={item.writingGrid}
                                          compact
                                        />
                                      </div>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })}
                            {remainingCount > 0 ? (
                              <p className="pl-5 text-xs text-muted-foreground">
                                +{toBengaliDigits(remainingCount)} …
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          ) : null}

          <Card className="min-w-0 gap-3 p-4">
            <div>
              <h3 className="font-medium">{t("Section types")}</h3>
              <p className="text-xs text-muted-foreground">
                {t("Pick a type to add new items to its section.")}
              </p>
            </div>
            {offeredTypes.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                {t("No section types are set up for this class and subject yet.")}
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {offeredTypes.map((type) => {
                  const existing =
                    sections.find(
                      (section) => section.payload.groupKind === type.key,
                    ) ?? null;
                  return (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => openSection(type, null, false, true)}
                      className="flex items-start justify-between gap-2 rounded-2xl border border-border/60 p-3 text-left transition hover:border-primary/50 hover:bg-surface/60"
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-bengali font-medium">
                          {type.labelBn}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {type.label}
                        </span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {existing
                            ? t("{count} items", {
                                count: existing.payload.items.length,
                              })
                            : `${toBengaliDigits(type.perItemMarks)} × ${toBengaliDigits(type.defaultChoose)}`}
                        </span>
                      </div>
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground">
                        <Plus className="size-4" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}

      {dialog && selectedSubject ? (
        <PrimarySectionDialog
          key={`${dialog.type.id}-${dialog.editing?.id ?? "new"}-${dialog.readOnly ? "view" : "edit"}-${dialog.append ? "append" : "full"}`}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          scope={scope}
          sectionType={dialog.type}
          chapters={chapters}
          classId={classId}
          classSubjectId={selectedSubject.classSubjectId}
          editing={dialog.editing}
          readOnly={dialog.readOnly}
          append={dialog.append}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}
