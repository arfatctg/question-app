"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCheck, ImageIcon, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import type { QuestionStatus, QuestionType } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useT } from "@/i18n/client";
import {
  listGlobalQuestionIds,
  publishAllGlobalDrafts,
  publishGlobalQuestions,
} from "@/lib/question-actions";
import { QUESTION_STATUS_META } from "@/lib/questions";
import { QuestionRowActions } from "./row-actions";

export type QuestionTableRow = {
  id: string;
  type: QuestionType;
  status: QuestionStatus;
  excerpt: string;
  /** The imported Bengali type name (মেডহাবি), when the row came from there. */
  sourceType: string | null;
  classLabel: string;
  subjectLabel: string;
  scope: string[];
  hasImage: boolean;
  marks: number | null;
};

type PendingAction = "matching" | "selected" | "all" | null;

export function QuestionTable({
  rows,
  canUpdate,
  canPublish,
  canDelete,
  draftCount,
  matchingDraftCount,
  filters,
}: {
  rows: QuestionTableRow[];
  canUpdate: boolean;
  canPublish: boolean;
  canDelete: boolean;
  draftCount: number;
  matchingDraftCount: number;
  filters: Record<string, string>;
}) {
  const t = useT();
  const router = useRouter();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [pending, startTransition] = React.useTransition();
  const [pendingAction, setPendingAction] = React.useState<PendingAction>(null);

  const draftRows = canPublish
    ? rows.filter((row) => row.status === "DRAFT")
    : [];
  const allOnPage =
    draftRows.length > 0 && draftRows.every((row) => selected.has(row.id));
  const someOnPage = draftRows.some((row) => selected.has(row.id));

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function togglePage(checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const row of draftRows) {
        if (checked) next.add(row.id);
        else next.delete(row.id);
      }
      return next;
    });
  }

  function publishSelected() {
    const ids = [...selected];
    startTransition(async () => {
      setPendingAction("selected");
      try {
        const result = await publishGlobalQuestions(ids);
        if (result.error) toast.error(t.text(result.error));
        else {
          toast.success(t.text(result.success));
          setSelected(new Set());
        }
        router.refresh();
      } catch {
        toast.error(t("Something went wrong. Please try again."));
      } finally {
        setPendingAction(null);
      }
    });
  }

  function publishAll() {
    if (
      !window.confirm(
        t.plural(draftCount, {
          one: "Publish all {count} draft question in the global bank? Every institution will be able to browse and copy them.",
          other: "Publish all {count} draft questions in the global bank? Every institution will be able to browse and copy them.",
        }),
      )
    ) {
      return;
    }
    startTransition(async () => {
      setPendingAction("all");
      try {
        const result = await publishAllGlobalDrafts();
        if (result.error) toast.error(t.text(result.error));
        else {
          toast.success(t.text(result.success));
          setSelected(new Set());
        }
        router.refresh();
      } catch {
        toast.error(t("Something went wrong. Please try again."));
      } finally {
        setPendingAction(null);
      }
    });
  }

  function selectMatching() {
    startTransition(async () => {
      setPendingAction("matching");
      try {
        const ids = await listGlobalQuestionIds(filters);
        setSelected(new Set(ids));
        if (ids.length === 0) toast.error(t("No draft questions match the filters."));
        else
          toast.success(
            t.plural(ids.length, {
              one: "{count} draft question selected.",
              other: "{count} draft questions selected.",
            }),
          );
      } catch {
        toast.error(t("Could not load the matching questions. Please try again."));
      } finally {
        setPendingAction(null);
      }
    });
  }

  const busy = pending || pendingAction !== null;

  return (
    <>
      {canPublish ? (
        <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
          <p className="text-sm text-muted-foreground">
            {selected.size > 0
              ? t.plural(selected.size, {
                  one: "{count} draft question selected",
                  other: "{count} draft questions selected",
                })
              : t("Tick drafts to publish them together.")}
          </p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {matchingDraftCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={selectMatching}
                disabled={busy}
              >
                {pendingAction === "matching" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <CheckCheck />
                )}
                {t("Select all {count} matching", { count: matchingDraftCount })}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={publishSelected}
              disabled={busy || selected.size === 0}
            >
              {pendingAction === "selected" ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Send />
              )}
              {t("Publish selected")}
              {selected.size > 0 ? ` (${selected.size})` : ""}
            </Button>
            {draftCount > 0 ? (
              <Button
                type="button"
                size="sm"
                onClick={publishAll}
                disabled={busy}
              >
                {pendingAction === "all" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Send />
                )}
                {t("Publish all drafts ({count})", { count: draftCount })}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow>
            {canPublish ? (
              <TableHead className="w-10">
                <input
                  type="checkbox"
                  aria-label={t("Select every draft on this page")}
                  className="size-4 accent-[var(--brand)]"
                  checked={allOnPage}
                  ref={(node) => {
                    if (node) node.indeterminate = someOnPage && !allOnPage;
                  }}
                  onChange={(event) => togglePage(event.target.checked)}
                  disabled={draftRows.length === 0}
                />
              </TableHead>
            ) : null}
            <TableHead>{t("Question")}</TableHead>
            <TableHead>{t("Type")}</TableHead>
            <TableHead>{t("Placement")}</TableHead>
            <TableHead>{t("Status")}</TableHead>
            <TableHead>{t("Marks")}</TableHead>
            <TableHead className="text-right">{t("Actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const meta = QUESTION_STATUS_META[row.status];
            return (
              <TableRow key={row.id}>
                {canPublish ? (
                  <TableCell>
                    <input
                      type="checkbox"
                      aria-label={t("Select this draft")}
                      className="size-4 accent-[var(--brand)]"
                      checked={selected.has(row.id)}
                      disabled={row.status !== "DRAFT"}
                      onChange={(event) => toggle(row.id, event.target.checked)}
                    />
                  </TableCell>
                ) : null}
                <TableCell className="max-w-md">
                  <Link
                    href={`/master/questions/${row.id}`}
                    className="line-clamp-2 font-medium text-foreground hover:underline"
                  >
                    {row.excerpt}
                  </Link>
                  <div className="mt-1 flex items-center gap-2 text-xs">
                    {row.scope.length ? <span>{row.scope.join(" · ")}</span> : null}
                    {row.hasImage ? (
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="size-3" />
                        {t("image")}
                      </span>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={row.type === "MCQ" ? "brand" : "outline"}>
                    {row.sourceType ??
                      (row.type === "MCQ" || row.type === "CQ"
                        ? t(row.type)
                        : row.type)}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm">
                  {row.classLabel} · {row.subjectLabel}
                </TableCell>
                <TableCell>
                  <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
                </TableCell>
                <TableCell className="tabular-nums">{row.marks ?? "—"}</TableCell>
                <TableCell>
                  <QuestionRowActions
                    questionId={row.id}
                    status={row.status}
                    canUpdate={canUpdate}
                    canPublish={canPublish}
                    canDelete={canDelete}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}
