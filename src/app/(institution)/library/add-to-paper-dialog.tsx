"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FilePlus2, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  addLibraryQuestionsToPapers,
  loadLibraryPaperTargets,
  type AddToPapersTarget,
  type LibraryTargetGroup,
} from "@/lib/library-actions";
import { useT } from "@/i18n/client";
import type { MessageKey, Translate } from "@/i18n/translate";
import type { LibraryQuestionItem } from "@/lib/library-queries";

const CREATE = "__new__";

type GroupChoice = {
  paperId: string | null;
  createTitle: string;
  examId: string;
};

const STATUS_LABEL = {
  DRAFT: "Draft",
  IN_PROGRESS: "In progress",
  COMPLETE: "Complete",
} satisfies Record<string, MessageKey>;

function statusLabel(t: Translate, status: string) {
  const key = STATUS_LABEL[status as keyof typeof STATUS_LABEL] as
    | MessageKey
    | undefined;
  return key ? t(key) : status;
}

export function AddToPaperDialog({
  open,
  questionIds,
  preview,
  classId,
  onClose,
  onDone,
}: {
  open: boolean;
  questionIds: string[];
  preview: LibraryQuestionItem[];
  /** The class being browsed, so shared questions go into its papers. */
  classId?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const t = useT();
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [groups, setGroups] = React.useState<LibraryTargetGroup[]>([]);
  const [exams, setExams] = React.useState<{ id: string; name: string }[]>([]);
  const [choices, setChoices] = React.useState<Record<string, GroupChoice>>({});
  const [busy, setBusy] = React.useState(false);

  const idsKey = questionIds.join(",");

  React.useEffect(() => {
    if (!open || !idsKey) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadLibraryPaperTargets(idsKey.split(","), classId || undefined)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          setError(result.error);
          setGroups([]);
          return;
        }
        setGroups(result.groups);
        setExams(result.exams);
        const initial: Record<string, GroupChoice> = {};
        for (const group of result.groups) {
          initial[group.key] = {
            paperId: group.papers[0]?.id ?? null,
            createTitle: `${group.className} ${group.subjectName} — ${group.type}`,
            examId: "",
          };
        }
        setChoices(initial);
      })
      .catch(() => setError(t("Could not load papers. Try again.")))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, idsKey, classId, t]);

  function patchChoice(key: string, update: Partial<GroupChoice>) {
    setChoices((current) => ({
      ...current,
      [key]: { ...(current[key] ?? { paperId: null, createTitle: "", examId: "" }), ...update },
    }));
  }

  async function handleConfirm() {
    const targets: AddToPapersTarget[] = groups.map((group) => {
      const choice = choices[group.key];
      return choice?.paperId
        ? { key: group.key, paperId: choice.paperId }
        : {
            key: group.key,
            paperId: null,
            createTitle: choice?.createTitle ?? "",
            examId: choice?.examId || null,
          };
    });

    setBusy(true);
    setError(null);
    try {
      const result = await addLibraryQuestionsToPapers({
        questionIds: idsKey.split(","),
        targets,
        classId: classId || null,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const parts = result.papers.map((paper) =>
        paper.skipped
          ? t("{title}: {added} added, {skipped} already there", {
              title: paper.title,
              added: paper.added,
              skipped: paper.skipped,
            })
          : t("{title}: {added} added", {
              title: paper.title,
              added: paper.added,
            }),
      );
      toast.success(parts.join(" · "));
      onDone();
      router.refresh();
    } catch {
      setError(t("Could not add the questions. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Add to paper")}</DialogTitle>
          <DialogDescription>
            {t(
              "Questions are grouped by class, subject and type. Choose where each group goes.",
            )}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("Finding matching papers…")}
          </div>
        ) : groups.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            {error ?? t("No questions selected.")}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {groups.map((group) => {
              const choice = choices[group.key] ?? {
                paperId: null,
                createTitle: "",
                examId: "",
              };
              const creating = !choice.paperId;
              const selectedPaper = group.papers.find(
                (paper) => paper.id === choice.paperId,
              );
              return (
                <div
                  key={group.key}
                  className="flex flex-col gap-3 rounded-2xl border border-border/70 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">
                        {group.className} · {group.subjectName}
                      </span>
                      <Badge variant="outline">{group.type}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {t.plural(group.questions.length, {
                          one: "{count} question",
                          other: "{count} questions",
                        })}
                      </span>
                    </div>
                  </div>

                  <ul className="flex flex-col gap-1">
                    {group.questions.slice(0, 3).map((question) => (
                      <li
                        key={question.id}
                        className="truncate text-xs text-muted-foreground"
                      >
                        — {question.excerpt || t("Untitled question")}
                      </li>
                    ))}
                    {group.questions.length > 3 ? (
                      <li className="text-xs text-muted-foreground">
                        {t("and {count} more", {
                          count: group.questions.length - 3,
                        })}
                      </li>
                    ) : null}
                  </ul>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium">{t("Destination")}</span>
                    <Select
                      value={choice.paperId ?? CREATE}
                      onValueChange={(value) => {
                        if (value === CREATE) {
                          patchChoice(group.key, { paperId: null });
                        } else {
                          patchChoice(group.key, { paperId: value });
                        }
                      }}
                    >
                      <SelectTrigger className="h-10 rounded-xl px-3 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {group.papers.map((paper) => (
                          <SelectItem key={paper.id} value={paper.id}>
                            {paper.title} · {statusLabel(t, paper.status)} (
                            {paper.itemCount})
                          </SelectItem>
                        ))}
                        <SelectItem value={CREATE}>
                          {t("Create a new paper for this group")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {selectedPaper ? (
                    <p className="text-xs text-muted-foreground">
                      {selectedPaper.alreadyInPaper > 0
                        ? t(
                            "{count} of these will be skipped — already in the paper.",
                            { count: selectedPaper.alreadyInPaper },
                          )
                        : t.plural(
                            selectedPaper.itemCount,
                            {
                              one: "Adds to {title}, which has {count} item.",
                              other: "Adds to {title}, which has {count} items.",
                            },
                            { title: selectedPaper.title },
                          )}
                    </p>
                  ) : null}

                  {creating ? (
                    <div className="flex flex-col gap-2 rounded-xl bg-surface/70 p-3">
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium">
                          {t("Paper title")}
                        </span>
                        <Input
                          value={choice.createTitle}
                          maxLength={160}
                          onChange={(event) =>
                            patchChoice(group.key, {
                              createTitle: event.target.value,
                            })
                          }
                          placeholder={t("e.g. Class 8 Science — Half yearly")}
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium">
                          {t("Exam (optional)")}
                        </span>
                        <Select
                          value={choice.examId || "none"}
                          onValueChange={(value) =>
                            patchChoice(group.key, {
                              examId: value === "none" ? "" : value,
                            })
                          }
                        >
                          <SelectTrigger className="h-10 rounded-xl px-3 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">{t("No exam")}</SelectItem>
                            {exams.map((exam) => (
                              <SelectItem key={exam.id} value={exam.id}>
                                {exam.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <FilePlus2 className="size-3.5" />
                        {t(
                          "A draft paper will be created and these questions added.",
                        )}
                      </p>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {error ? (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("Cancel")}
          </Button>
          <Button
            variant="brand"
            onClick={() => void handleConfirm()}
            disabled={busy || loading || groups.length === 0}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Plus />}
            {t.plural(preview.length, {
              one: "Add {count} question",
              other: "Add {count} questions",
            })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
