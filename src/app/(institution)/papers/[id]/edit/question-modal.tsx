"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, Pencil, Plus, Save } from "lucide-react";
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
  isCqPayload,
  isMcqPayload,
  readDraftFromForm,
  romanOptionKey,
  validateQuestionDraft,
} from "@/lib/questions";
import {
  forkQuestionToInstitution,
  saveInstitutionQuestion,
  savePaperItemToLibrary,
} from "@/lib/paper-actions";
import { instituteQuestionSource } from "@/lib/question-source";
import type { PaperItemEdit, PaperQuestionSnapshot } from "@/lib/paper-types";

type ModalQuestion = {
  snapshot: PaperQuestionSnapshot;
  inPaper: boolean;
  /** The paper row's current marks, so editing starts from what the paper uses. */
  marks: number;
};

export function QuestionModal({
  question,
  paperId,
  inPaper,
  canEditQuestion,
  canEditInPaper,
  canForkQuestion,
  canAdd,
  onClose,
  onAdd,
  onUpdated,
  onPaperEdited,
  onForked,
}: {
  question: ModalQuestion | null;
  paperId: string;
  inPaper: boolean;
  canEditQuestion: boolean;
  canEditInPaper: boolean;
  canForkQuestion: boolean;
  canAdd: boolean;
  onClose: () => void;
  onAdd: (() => void) | null;
  onUpdated: (
    questionId: string,
    patch: {
      payload: PaperQuestionSnapshot["payload"];
      marks: number | null;
      language: PaperQuestionSnapshot["language"];
      version: number;
      fingerprint: string;
    },
  ) => void;
  onPaperEdited: (questionId: string, edit: PaperItemEdit) => void;
  onForked: (sourceId: string, snapshot: PaperQuestionSnapshot) => void;
}) {
  const router = useRouter();
  const [mode, setMode] = React.useState<"view" | "edit">("view");
  const [showAnswers, setShowAnswers] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"save" | "fork" | null>(null);
  const [mcqOverrides, setMcqOverrides] = React.useState<
    Record<string, boolean>
  >({});

  const questionId = question?.snapshot.questionId;

  React.useEffect(() => {
    setMode("view");
    setShowAnswers(false);
    setError(null);
    setMcqOverrides({});
  }, [questionId]);

  if (!question) return null;

  const { snapshot } = question;
  const payload = snapshot.payload;
  const mcq = isMcqPayload(payload) ? payload : null;
  const cq = isCqPayload(payload) ? payload : null;
  const isMcq = snapshot.type === "MCQ";
  const storedSource = snapshot.source ?? "";
  // Institutes never see the "AI generated" marker; the full string is kept
  // when the source field is saved unchanged.
  const visibleSource = instituteQuestionSource(storedSource) ?? "";

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question) return;
    const form = event.currentTarget;
    const draft = readDraftFromForm(new FormData(form));
    setBusy("save");
    setError(null);
    if (canEditInPaper) {
      const validation = validateQuestionDraft(draft);
      setBusy(null);
      if (!validation.ok) {
        setError(validation.error);
        return;
      }
      onPaperEdited(snapshot.questionId, {
        language: draft.language,
        draft,
      });
      setMode("view");
      toast.success("Question changed in this paper only.");
      return;
    }
    try {
      const result = await saveInstitutionQuestion({
        questionId: snapshot.questionId,
        language: draft.language,
        stem: draft.stem,
        options: draft.options,
        correctIndex: draft.correctIndex,
        explanation: draft.explanation,
        parts: draft.parts,
        marks: draft.marks,
        source: draft.source === visibleSource ? storedSource : draft.source,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (!result.payload) {
        setError("The saved question could not be read.");
        return;
      }
      onUpdated(snapshot.questionId, {
        payload: result.payload,
        marks: result.marks,
        language: result.language,
        version: result.version,
        fingerprint: result.fingerprint,
      });
      setMode("view");
      toast.success("Question updated. Papers keep their saved copy until edited.");
      router.refresh();
    } catch {
      setError("Could not save the question. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveToLibrary() {
    setBusy("fork");
    setError(null);
    try {
      if (inPaper) {
        const saved = await savePaperItemToLibrary({
          paperId,
          questionId: snapshot.questionId,
        });
        if (!saved.ok) {
          setError(saved.error);
          return;
        }
        toast.success(
          saved.existed
            ? "Your library already has this question."
            : "Saved to your institution's question bank.",
        );
        router.refresh();
        return;
      }
      const result = await forkQuestionToInstitution(snapshot.questionId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onForked(snapshot.questionId, result.snapshot);
      toast.success(
        result.existed
          ? "Using your institution's existing copy of this question."
          : "Copied to your institution's question bank.",
      );
      router.refresh();
    } catch {
      setError("Could not copy the question. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            Question
            <Badge variant="outline">{snapshot.type}</Badge>
            {snapshot.institutionId === null ? (
              <Badge variant="brand">Global</Badge>
            ) : (
              <Badge variant="muted">Institution</Badge>
            )}
            {snapshot.editedInPaper ? (
              <Badge variant="warning">Edited in paper</Badge>
            ) : null}
            <span className="text-xs font-normal text-muted-foreground">
              v{snapshot.version}
            </span>
          </DialogTitle>
          <DialogDescription>
            {mode === "edit"
              ? canEditInPaper
                ? "Changes stay inside this paper. The question library is not updated."
                : "Editing the bank question updates new papers. This paper keeps its saved copy until you edit it here."
              : "Preview the full question before adding it."}
          </DialogDescription>
        </DialogHeader>

        {mode === "view" ? (
          <div className="flex flex-col gap-3">
            <QuestionBody
              payload={payload}
              showAnswers={showAnswers}
              language={snapshot.language}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="accent-brand"
                  checked={showAnswers}
                  onChange={(event) => setShowAnswers(event.target.checked)}
                />
                Show answers
              </label>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>
                  {QUESTION_LANGUAGES.find(
                    (entry) => entry.value === snapshot.language,
                  )?.label ?? snapshot.language}
                </span>
                {visibleSource ? (
                  <>
                    <span aria-hidden>·</span>
                    <span className="max-w-[220px] truncate">
                      {visibleSource}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <form
            id="question-edit-form"
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            <input type="hidden" name="type" value={snapshot.type} />
            {canEditInPaper ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="modal-marks" className="text-xs font-medium">
                  Marks in this paper
                </label>
                <Input
                  id="modal-marks"
                  name="marks"
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.5}
                  defaultValue={question.marks ?? snapshot.marks ?? 1}
                  className="h-9 w-24"
                />
              </div>
            ) : isMcq || (cq?.parts.length ?? 0) > 0 ? (
              <input type="hidden" name="marks" value={snapshot.marks ?? 1} />
            ) : (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="modal-marks" className="text-xs font-medium">
                  Marks
                </label>
                <Input
                  id="modal-marks"
                  name="marks"
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.5}
                  defaultValue={snapshot.marks ?? 1}
                  className="h-9 w-24"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="modal-language"
                  className="text-xs font-medium"
                >
                  Language
                </label>
                <select
                  id="modal-language"
                  name="language"
                  defaultValue={snapshot.language}
                  className="h-9 rounded-xl border border-border bg-background px-3 text-sm"
                >
                  {QUESTION_LANGUAGES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="modal-source" className="text-xs font-medium">
                  Source
                </label>
                <Input
                  id="modal-source"
                  name="source"
                  defaultValue={visibleSource}
                  maxLength={200}
                  placeholder="e.g. Dhaka Board 2025"
                />
              </div>
            </div>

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
                voiceLanguage={snapshot.language}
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
                        defaultChecked={
                          (mcq?.correctIndex ?? 0) === index
                        }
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
                        voiceLanguage={snapshot.language}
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
                    voiceLanguage={snapshot.language}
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
                        voiceLanguage={snapshot.language}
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
                                  voiceLanguage={snapshot.language}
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
                          voiceLanguage={snapshot.language}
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
                form="question-edit-form"
                variant="brand"
                disabled={busy !== null}
              >
                {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}
                Save changes
              </Button>
            </>
          ) : (
            <>
              {!inPaper && canForkQuestion ? (
                <Button
                  variant="outline"
                  onClick={() => void handleSaveToLibrary()}
                  disabled={busy !== null}
                >
                  {busy === "fork" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Copy />
                  )}
                  Save to my library
                </Button>
              ) : null}
              {inPaper &&
              (snapshot.institutionId === null || snapshot.editedInPaper) &&
              canForkQuestion ? (
                <Button
                  variant="outline"
                  onClick={() => void handleSaveToLibrary()}
                  disabled={busy !== null}
                >
                  {busy === "fork" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Copy />
                  )}
                  Save to my library
                </Button>
              ) : null}
              {canEditQuestion || canEditInPaper ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setMode("edit");
                    setError(null);
                  }}
                >
                  <Pencil />
                  Edit
                </Button>
              ) : null}
              {inPaper ? (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  In this paper
                </span>
              ) : onAdd && canAdd ? (
                <Button variant="brand" onClick={onAdd}>
                  <Plus />
                  Add to paper
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
