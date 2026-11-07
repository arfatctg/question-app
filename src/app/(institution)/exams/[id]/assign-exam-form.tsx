"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { emptyActionState } from "@/lib/form-state";
import { assignExam } from "../exam-actions";

type AssignExamFormProps = {
  examId: string;
  currentAssigneeId: string | null;
  members: { id: string; name: string; role: string | null }[];
};

export function AssignExamForm({
  examId,
  currentAssigneeId,
  members,
}: AssignExamFormProps) {
  const [state, formAction, pending] = React.useActionState(
    assignExam,
    emptyActionState,
  );

  React.useEffect(() => {
    if (state.success) toast.success(state.success);
    if (state.error) toast.error(state.error);
  }, [state]);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="examId" value={examId} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <select
          name="assigneeId"
          defaultValue={currentAssigneeId ?? ""}
          aria-label="Exam assignee"
          className="h-11 w-full rounded-full border border-transparent bg-surface px-5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:max-w-sm"
        >
          <option value="">Unassigned</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
              {member.role ? ` · ${member.role}` : ""}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? "Saving…" : "Assign"}
        </Button>
      </div>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
