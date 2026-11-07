"use client";

import { useActionState } from "react";
import { Loader2, SquarePen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { emptyActionState } from "@/lib/form-state";
import { createPaperFromSlot } from "@/lib/paper-actions";

export function StartPaperButton({ slotId }: { slotId: string }) {
  const [state, formAction, pending] = useActionState(
    createPaperFromSlot,
    emptyActionState,
  );

  return (
    <form action={formAction} className="flex flex-col items-center gap-2">
      <input type="hidden" name="slotId" value={slotId} />
      <Button type="submit" variant="brand" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <SquarePen />}
        Open paper builder
      </Button>
      {state.error ? (
        <p className="text-xs text-danger" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
