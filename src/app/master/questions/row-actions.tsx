"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Eye,
  Loader2,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import {
  deleteGlobalQuestion,
  setGlobalQuestionStatus,
} from "@/lib/question-actions";
import type { QuestionStatus } from "@prisma/client";

export function QuestionRowActions({
  questionId,
  status,
  canUpdate,
  canPublish,
  canDelete,
}: {
  questionId: string;
  status: QuestionStatus;
  canUpdate: boolean;
  canPublish: boolean;
  canDelete: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  function run(action: () => Promise<{ error?: string; success?: string }>) {
    startTransition(async () => {
      try {
        const result = await action();
        if (result.error) toast.error(t.text(result.error));
        else if (result.success) toast.success(t.text(result.success));
        router.refresh();
      } catch {
        toast.error(t("Something went wrong. Please try again."));
      }
    });
  }

  function changeStatus(next: QuestionStatus) {
    const data = new FormData();
    data.set("questionId", questionId);
    data.set("status", next);
    run(() => setGlobalQuestionStatus(emptyActionState, data));
  }

  function remove() {
    if (
      !window.confirm(
        t("Delete this question from the global bank? Existing papers keep their copy."),
      )
    ) {
      return;
    }
    const data = new FormData();
    data.set("questionId", questionId);
    run(() => deleteGlobalQuestion(emptyActionState, data));
  }

  const hasMenu = canUpdate || canPublish || canDelete;

  return (
    <div className="flex items-center justify-end gap-1">
      <Button asChild variant="ghost" size="icon-sm">
        <Link href={`/master/questions/${questionId}`} aria-label={t("View question")}>
          <Eye />
        </Link>
      </Button>
      {hasMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Question actions")}
              disabled={pending}
            >
              {pending ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canUpdate ? (
              <DropdownMenuItem asChild>
                <Link href={`/master/questions/${questionId}`}>
                  <Pencil />
                  {t("Edit question")}
                </Link>
              </DropdownMenuItem>
            ) : null}
            {canPublish && status !== "PUBLISHED" ? (
              <DropdownMenuItem onSelect={() => changeStatus("PUBLISHED")}>
                <Send />
                {t("Publish")}
              </DropdownMenuItem>
            ) : null}
            {canPublish && status !== "DRAFT" ? (
              <DropdownMenuItem onSelect={() => changeStatus("DRAFT")}>
                <Archive />
                {t("Move to draft")}
              </DropdownMenuItem>
            ) : null}
            {canPublish && status !== "ARCHIVED" ? (
              <DropdownMenuItem onSelect={() => changeStatus("ARCHIVED")}>
                <Archive />
                {t("Archive")}
              </DropdownMenuItem>
            ) : null}
            {canDelete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={remove}
                  className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                >
                  <Trash2 />
                  {t("Delete")}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
