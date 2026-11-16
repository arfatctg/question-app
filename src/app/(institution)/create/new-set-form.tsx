"use client";

import { useActionState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/master/form-fields";
import { emptyActionState } from "@/lib/form-state";
import { createPaperFromSlot } from "@/lib/paper-actions";

export function NewSetForm({ slotId }: { slotId: string }) {
  const [state, formAction, pending] = useActionState(
    createPaperFromSlot,
    emptyActionState,
  );

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="slotId" value={slotId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Set name" htmlFor="new-set-name">
          <Input
            id="new-set-name"
            name="setName"
            placeholder="Set A"
            maxLength={40}
          />
        </Field>
        <Field label="Set name in Bangla" htmlFor="new-set-name-bn">
          <Input
            id="new-set-name-bn"
            name="setNameBn"
            placeholder="ক সেট"
            maxLength={40}
          />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        Optional — leave both blank for a single paper with no set. A name is
        printed on the paper so students and teachers can tell sets apart.
      </p>
      {state.error ? (
        <p className="text-xs text-danger" role="alert">
          {state.error}
        </p>
      ) : null}
      <div>
        <Button type="submit" variant="brand" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Plus />}
          Create question set
        </Button>
      </div>
    </form>
  );
}
