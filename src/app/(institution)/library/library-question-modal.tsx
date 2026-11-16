"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, Pencil, Save, Trash2 } from "lucide-react";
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
import { QuestionBody } from "@/components/questions/question-body";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import {
  MCQ_OPTION_KEYS,
  QUESTION_LANGUAGES,
  QUESTION_STATUS_META,
  isCqPayload,
  isMcqPayload,
  questionExcerpt,
  readDraftFromForm,
  romanOptionKey,
} from "@/lib/questions";
import {
  deleteLibraryQuestion,
  saveLibraryQuestion,
} from "@/lib/library-actions";
import { instituteQuestionSource } from "@/lib/question-source";
import type { LibraryQuestionItem } from "@/lib/library-queries";
import type { QuestionDifficulty } from "@prisma/client";

const DIFFICULTIES: { value: QuestionDifficulty; label: string }[] = [
  { value: "EASY", label: "Easy" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HARD", label: "Hard" },
];

function difficultyLabel(value: QuestionDifficulty | null) {
  return DIFFICULTIES.find((entry) => entry.value === value)?.label ?? null;
}

export function LibraryQuestionModal({
  question,
  canEdit,
  canCreate,
  canDelete,
  trash,
  onClose,
  onSaved,
  onDeleted,
}: {
  question: LibraryQuestionItem | null;
  canEdit: boolean;
  canCreate: boolean;
  canDelete: boolean;
  trash: boolean;
  onClose: () => void;
  onSaved: (item: LibraryQuestionItem) => void;
  onDeleted: (id: string) => void;
}) {
  const router = useRouter();
  const [current, setCurrent] = React.useState(question);
  const [mode, setMode] = React.useState<"view" | "edit">("view");
  const [showAnswers, setShowAnswers] = React.useState(false);
  const [banner, setBanner] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"save" | "delete" | null>(null);
  const [mcqOverrides, setMcqOverrides] = React.useState<
    Record<string, boolean>
  >({});

  // Only reset when a different question is opened. Re-running on every prop
  // change would clear the "custom copy" banner right after a save.
  const openId = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!question) {
      openId.current = null;
      return;
    }
    if (openId.current === question.id) return;
    openId.current = question.id;
    setCurrent(question);
    setMode("view");
    setShowAnswers(false);
    setBanner(null);
    setError(null);
    setBusy(null);
    setMcqOverrides({});
  }, [question]);

  if (!current) return null;

  const payload = current.payload;
  const mcq = isMcqPayload(payload) ? payload : null;
  const cq = isCqPayload(payload) ? payload : null;
  const isMcq = current.type === "MCQ";
  const status = QUESTION_STATUS_META[current.status];
  const canEditThis = canEdit && (current.isGlobal ? canCreate : true);
  const storedSource = current.source ?? "";
  // Institutes never see the "AI generated" marker; the full string is kept
  // when the source field is saved unchanged.
  const visibleSource = instituteQuestionSource(storedSource) ?? "";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const draft = readDraftFromForm(data);
    const difficultyRaw = String(data.get("difficulty") ?? "").toUpperCase();
    const difficulty: QuestionDifficulty | "" =
      difficultyRaw === "EASY" ||
      difficultyRaw === "MEDIUM" ||
      difficultyRaw === "HARD"
        ? (difficultyRaw as QuestionDifficulty)
        : "";
    const submittedSource =
      draft.source === visibleSource ? storedSource : draft.source;

    setBusy("save");
    setError(null);
    try {
      const result = await saveLibraryQuestion({
        questionId: current.id,
        language: draft.language,
        stem: draft.stem,
        options: draft.options,
        correctIndex: draft.correctIndex,
        explanation: draft.explanation,
        parts: draft.parts,
        marks: draft.marks,
        source: submittedSource,
        difficulty,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (!result.payload) {
        setError("The saved question could not be read.");
        return;
      }
      const forked = result.forked;
      const next: LibraryQuestionItem = {
        ...current,
        id: result.questionId,
        institutionId: current.institutionId ?? "institution",
        isGlobal: false,
        originQuestionId: current.isGlobal
          ? current.id
          : current.originQuestionId,
        payload: result.payload,
        excerpt: questionExcerpt(result.payload.stem ?? "", 220),
        language: result.language,
        marks: result.marks,
        difficulty: result.difficulty,
        version: result.version,
        source:
          submittedSource.trim() || (forked ? "Global bank copy" : null),
        updatedAt: new Date().toISOString(),
      };
      setCurrent(next);
      setMode("view");
      if (forked) {
        setBanner("Custom copy — saved to My Library.");
        toast.success(result.existed ? "Custom copy updated." : "Custom copy saved.");
      } else {
        toast.success("Question updated.");
      }
      onSaved(next);
      router.refresh();
    } catch {
      setError("Something went wrong while saving. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    if (!current) return;
    if (
      !window.confirm(
        "Move this question to trash? Questions already placed in papers keep their snapshot.",
      )
    ) {
      return;
    }
    setBusy("delete");
    setError(null);
    try {
      const result = await deleteLibraryQuestion(current.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success("Question moved to trash.");
      onDeleted(current.id);
      router.refresh();
    } catch {
      setError("Could not delete the question. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={Boolean(question)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>{isMcq ? "MCQ" : "CQ"} question</span>
            <Badge variant={status.variant}>{status.label}</Badge>
            {difficultyLabel(current.difficulty) ? (
              <Badge variant="muted">
                {difficultyLabel(current.difficulty)}
              </Badge>
            ) : null}
            {current.isGlobal ? (
              <Badge variant="brand">Global bank</Badge>
            ) : current.originQuestionId ? (
              <Badge variant="success">Custom copy</Badge>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            {current.className} · {current.subjectName}
            {current.lessonTitle ? ` · ${current.lessonTitle}` : ""}
            {" · "}
            v{current.version}
          </DialogDescription>
        </DialogHeader>

        {banner ? (
          <div className="flex items-center gap-2 rounded-2xl border border-brand/25 bg-brand-50/70 px-4 py-3 text-sm text-brand-800">
            <Copy className="size-4 shrink-0" />
            {banner}
          </div>
        ) : null}

        {mode === "view" ? (
          <div className="flex flex-col gap-4">
            <QuestionBody
              payload={payload}
              showAnswers={showAnswers}
              language={current.language}
            />

            {current.media.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {current.media.map((media, index) =>
                  media.mimeType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={index}
                      src={media.url}
                      alt=""
                      className="max-h-48 rounded-2xl border border-border object-contain"
                    />
                  ) : (
                    <a
                      key={index}
                      href={media.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-2xl border border-border px-3 py-2 text-xs text-brand underline"
                    >
                      Attachment {index + 1}
                    </a>
                  ),
                )}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-surface/70 px-4 py-3 text-xs text-muted-foreground">
              <span>Language: {current.language}</span>
              <span>
                {current.marks != null
                  ? `${current.marks} ${current.marks === 1 ? "mark" : "marks"}`
                  : cq
                    ? `${cq.parts.reduce((sum, part) => sum + part.marks, 0)} marks`
                    : "No marks set"}
              </span>
              <span>
                Used in {current.paperCount}{" "}
                {current.paperCount === 1 ? "paper" : "papers"}
              </span>
              {visibleSource ? <span>Source: {visibleSource}</span> : null}
              {current.createdByName ? (
                <span>Created by {current.createdByName}</span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowAnswers((value) => !value)}
              >
                {showAnswers ? "Hide answers" : "Show answers"}
              </Button>
            </div>
          </div>
        ) : (
          <form
            id="library-edit-form"
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            <input type="hidden" name="type" value={current.type} />
            <input
              type="hidden"
              name="marks"
              value={current.marks ?? ""}
            />

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="library-language" className="text-xs font-medium">
                  Language
                </label>
                <select
                  id="library-language"
                  name="language"
                  defaultValue={current.language}
                  className="h-10 rounded-xl border border-border bg-white px-3 text-sm"
                >
                  {QUESTION_LANGUAGES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="library-difficulty"
                  className="text-xs font-medium"
                >
                  Difficulty
                </label>
                <select
                  id="library-difficulty"
                  name="difficulty"
                  defaultValue={current.difficulty ?? ""}
                  className="h-10 rounded-xl border border-border bg-white px-3 text-sm"
                >
                  <option value="">Not set</option>
                  {DIFFICULTIES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="library-source" className="text-xs font-medium">
                  Source
                </label>
                <Input
                  id="library-source"
                  name="source"
                  defaultValue={visibleSource}
                  maxLength={200}
                  placeholder="e.g. Dhaka Board 2025"
                />
              </div>
            </div>

            {current.paperCount > 0 ? (
              <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                This question is used in {current.paperCount}{" "}
                {current.paperCount === 1 ? "paper" : "papers"}. Finalized
                papers keep their snapshot, so printed papers will not change.
              </p>
            ) : null}

            {current.isGlobal ? (
              <p className="rounded-2xl border border-brand/20 bg-brand-50/60 px-4 py-3 text-xs text-brand-800">
                Saving creates an institution-owned copy. The global question
                stays unchanged.
              </p>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">
                {isMcq ? "Question" : "Stem"}
              </span>
              <RichTextEditor
                name="stem"
                defaultValue={payload.stem}
                placeholder="Write the question…"
                minHeight={110}
                ariaLabel="Question text"
                voiceLanguage={current.language}
              />
            </div>

            {isMcq ? (
              <>
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium">
                    Options — choose the correct one
                  </span>
                  {(mcq?.options ?? []).map((option, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="correctIndex"
                        value={index}
                        defaultChecked={(mcq?.correctIndex ?? 0) === index}
                        className="accent-brand"
                        aria-label={`Mark option ${MCQ_OPTION_KEYS[index]} correct`}
                      />
                      <span className="w-4 text-xs text-muted-foreground">
                        {MCQ_OPTION_KEYS[index]}
                      </span>
                      <RichTextEditor
                        name={`option_${index}`}
                        defaultValue={option}
                        placeholder={`Option ${MCQ_OPTION_KEYS[index]}`}
                        minHeight={52}
                        ariaLabel={`Option ${MCQ_OPTION_KEYS[index]}`}
                        voiceLanguage={current.language}
                      />
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium">Explanation</span>
                  <RichTextEditor
                    name="explanation"
                    defaultValue={mcq?.explanation ?? ""}
                    placeholder="Optional explanation"
                    minHeight={64}
                    ariaLabel="Explanation"
                    voiceLanguage={current.language}
                  />
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-3">
                <span className="text-xs font-medium">Parts</span>
                {(cq?.parts ?? []).map((part) => {
                  const partIsMcq =
                    mcqOverrides[part.key] ??
                    (part.options?.length ?? 0) >= 2;

                  return (
                    <div
                      key={part.key}
                      className="flex flex-col gap-2 rounded-2xl border border-border/60 p-3"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium">({part.key})</span>
                        <Input
                          name={`part_${part.key}_marks`}
                          type="number"
                          min={0.5}
                          max={100}
                          step={0.5}
                          defaultValue={part.marks}
                          className="h-8 w-20"
                          aria-label={`Marks for part ${part.key}`}
                        />
                        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            className="accent-brand"
                            checked={partIsMcq}
                            onChange={(event) =>
                              setMcqOverrides((current) => ({
                                ...current,
                                [part.key]: event.target.checked,
                              }))
                            }
                          />
                          MCQ
                        </label>
                      </div>
                      <RichTextEditor
                        name={`part_${part.key}`}
                        defaultValue={part.text}
                        placeholder={`Part (${part.key})`}
                        minHeight={64}
                        ariaLabel={`Part ${part.key}`}
                        voiceLanguage={current.language}
                      />
                      {partIsMcq ? (
                        <>
                          <input
                            type="hidden"
                            name={`part_${part.key}_kind`}
                            value="mcq"
                          />
                          {[0, 1, 2, 3].map((index) => (
                            <div key={index} className="flex items-center gap-2">
                              <span className="w-7 shrink-0 text-xs text-muted-foreground">
                                ({romanOptionKey(index)})
                              </span>
                              <div className="min-w-0 flex-1">
                                <RichTextEditor
                                  name={`part_${part.key}_option_${index}`}
                                  defaultValue={part.options?.[index] ?? ""}
                                  placeholder={`Option ${romanOptionKey(index)}`}
                                  minHeight={48}
                                  ariaLabel={`Option ${romanOptionKey(index)} of part ${part.key}`}
                                  voiceLanguage={current.language}
                                />
                              </div>
                              <input
                                type="radio"
                                name={`part_${part.key}_correctIndex`}
                                value={index}
                                defaultChecked={
                                  (part.correctIndex ?? -1) === index
                                }
                                className="accent-brand"
                                aria-label={`Mark option ${romanOptionKey(index)} of part ${part.key} correct`}
                              />
                            </div>
                          ))}
                        </>
                      ) : (
                        <RichTextEditor
                          name={`part_${part.key}_answer`}
                          defaultValue={part.answer ?? ""}
                          placeholder="Optional answer"
                          minHeight={48}
                          ariaLabel={`Answer for part ${part.key}`}
                          voiceLanguage={current.language}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {error ? (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </form>
        )}

        {mode === "view" && error ? (
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}

        <DialogFooter className="gap-2">
          {mode === "edit" ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setMode("view");
                  setError(null);
                }}
                disabled={busy !== null}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="library-edit-form"
                variant="brand"
                disabled={busy !== null}
              >
                {busy === "save" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Save />
                )}
                Save changes
              </Button>
            </>
          ) : (
            <>
              {!trash && canDelete && !current.isGlobal ? (
                <Button
                  variant="ghost"
                  className="text-danger hover:text-danger"
                  onClick={() => void handleDelete()}
                  disabled={busy !== null}
                >
                  {busy === "delete" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Trash2 />
                  )}
                  Delete
                </Button>
              ) : null}
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              {!trash && canEditThis ? (
                <Button
                  variant="brand"
                  onClick={() => {
                    setMode("edit");
                    setError(null);
                  }}
                >
                  <Pencil />
                  Edit
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
