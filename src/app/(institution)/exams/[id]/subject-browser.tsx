"use client";

import * as React from "react";
import Link from "next/link";
import type { PaperStatus } from "@prisma/client";
import { Loader2, Plus, Search } from "lucide-react";
import { Field } from "@/components/master/form-fields";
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
import { useT } from "@/i18n/client";
import { PAPER_STATUS_LABEL } from "@/lib/exam-status";
import { emptyActionState } from "@/lib/form-state";
import { createPaperFromSlot } from "@/lib/paper-actions";
import { cn } from "@/lib/utils";

const paperStatusBadge = {
  DRAFT: "muted",
  IN_PROGRESS: "warning",
  COMPLETE: "brand",
  FINALIZED: "success",
} as const;

export type SubjectPaper = {
  id: string;
  title: string;
  setName: string | null;
  setNameBn: string | null;
  status: PaperStatus;
  itemCount: number;
};

export type SubjectSlot = {
  id: string;
  paperType: string;
  questionCount: number;
  marks: number;
  papers: SubjectPaper[];
};

export type SubjectCardData = {
  subjectId: string;
  subjectName: string;
  slots: SubjectSlot[];
};

function NewSetDialog({
  subject,
  onClose,
}: {
  subject: SubjectCardData | null;
  onClose: () => void;
}) {
  const t = useT();
  const [selectedSlotId, setSelectedSlotId] = React.useState("");
  const [state, formAction, pending] = React.useActionState(
    createPaperFromSlot,
    emptyActionState,
  );

  React.useEffect(() => {
    if (!subject) return;
    setSelectedSlotId(subject.slots[0]?.id ?? "");
  }, [subject]);

  return (
    <Dialog open={subject !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("New question set")}</DialogTitle>
          <DialogDescription>
            {subject ? `${subject.subjectName} — ${t("Name the set, then add questions and finalise it like any other paper.")}` : ""}
          </DialogDescription>
        </DialogHeader>

        {subject ? (
          <form action={formAction} className="flex flex-col gap-4">
            <input type="hidden" name="slotId" value={selectedSlotId} />

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground">
                {t("Paper type")}
              </p>
              <div
                role="radiogroup"
                aria-label={t("Paper type")}
                className="grid gap-1.5 rounded-xl bg-surface p-1"
                style={{
                  gridTemplateColumns: `repeat(${Math.max(1, subject.slots.length)}, minmax(0, 1fr))`,
                }}
              >
                {subject.slots.map((slot) => {
                  const active = slot.id === selectedSlotId;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelectedSlotId(slot.id)}
                      className={cn(
                        "h-9 rounded-lg px-3 text-xs font-semibold transition-colors",
                        active
                          ? "border border-brand/40 bg-white text-brand shadow-xs"
                          : "border border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {slot.paperType}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("Set name")} htmlFor="modal-set-name">
                <Input
                  id="modal-set-name"
                  name="setName"
                  placeholder={t("Set A")}
                  maxLength={40}
                />
              </Field>
              <Field label={t("Set name in Bangla")} htmlFor="modal-set-name-bn">
                <Input
                  id="modal-set-name-bn"
                  name="setNameBn"
                  placeholder={t("Set A")}
                  maxLength={40}
                />
              </Field>
            </div>

            <p className="text-xs text-muted-foreground">
              {t(
                "Optional — leave both blank for a single paper with no set. A name is printed on the paper so students and teachers can tell sets apart.",
              )}
            </p>

            {state.error ? (
              <p className="text-xs text-danger" role="alert">
                {state.error}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={pending}
              >
                {t("Cancel")}
              </Button>
              <Button
                type="submit"
                variant="brand"
                disabled={pending || !selectedSlotId}
              >
                {pending ? <Loader2 className="animate-spin" /> : <Plus />}
                {t("Create question set")}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function SubjectBrowser({
  subjects,
  canCreatePaper,
}: {
  subjects: SubjectCardData[];
  canCreatePaper: boolean;
}) {
  const t = useT();
  const [query, setQuery] = React.useState("");
  const [activeSubject, setActiveSubject] =
    React.useState<SubjectCardData | null>(null);
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? subjects.filter((subject) =>
        subject.subjectName.toLowerCase().includes(needle),
      )
    : subjects;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative w-full max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search subjects by name")}
          aria-label={t("Search subjects by name")}
          className="h-10 pl-11 text-sm"
        />
      </div>

      {visible.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          {t("No subjects match your search.")}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((subject) => {
            const questions = subject.slots.reduce(
              (sum, slot) => sum + slot.questionCount,
              0,
            );
            return (
              <div
                key={subject.subjectId}
                data-subject-card={subject.subjectId}
                className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 truncate text-base font-semibold">
                    {subject.subjectName}
                  </h2>
                  <span className="shrink-0 rounded-lg bg-surface px-2.5 py-1 text-xs font-semibold text-brand-800 tabular-nums">
                    {t("{count} questions", { count: questions })}
                  </span>
                </div>

                <div className="flex flex-1 flex-col divide-y divide-border/60">
                  {subject.slots.map((slot) => {
                    return (
                      <div
                        key={slot.id}
                        data-slot-paper-type={slot.paperType}
                        className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline">{slot.paperType}</Badge>
                            {slot.papers.length ? (
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {t("{count} questions · {marks} marks", {
                                  count: slot.questionCount,
                                  marks: slot.marks,
                                })}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {t("Not started")}
                              </span>
                            )}
                          </div>
                        </div>

                        {slot.papers.length ? (
                          <div className="flex flex-col gap-1">
                            {slot.papers.map((paper) => (
                              <Link
                                key={paper.id}
                                href={`/papers/${paper.id}/edit`}
                                className="flex items-center gap-2 hover:underline"
                              >
                                <Badge
                                  variant={paperStatusBadge[paper.status]}
                                >
                                  {t.text(PAPER_STATUS_LABEL[paper.status])}
                                </Badge>
                                <span className="min-w-0 flex-1 truncate text-xs">
                                  {paper.setName ||
                                    paper.setNameBn ||
                                    paper.title}
                                </span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {paper.itemCount}
                                </span>
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {canCreatePaper && subject.slots.length > 0 ? (
                  <div className="flex justify-end border-t border-border/60 pt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveSubject(subject)}
                    >
                      {t("New set")}
                      <Plus />
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <NewSetDialog
        subject={activeSubject}
        onClose={() => setActiveSubject(null)}
      />
    </div>
  );
}
