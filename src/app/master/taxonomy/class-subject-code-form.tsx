"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { updateClassSubjectCode } from "@/lib/master-actions";

type ActionState = { error?: string; success?: string };
const INITIAL: ActionState = {};

export function ClassSubjectCodeForm({
  classSubjectId,
  initialCode,
}: {
  classSubjectId: string;
  initialCode: string | null;
}) {
  const t = useT();
  const [code, setCode] = React.useState(initialCode ?? "");
  const [state, action, pending] = React.useActionState(
    updateClassSubjectCode,
    INITIAL,
  );

  React.useEffect(() => {
    setCode(initialCode ?? "");
  }, [initialCode, classSubjectId]);

  React.useEffect(() => {
    if (state.error) toast.error(state.error);
    else if (state.success) toast.success(state.success);
  }, [state]);

  return (
    <form action={action} className="flex items-center gap-1.5">
      <input type="hidden" name="classSubjectId" value={classSubjectId} />
      <label className="sr-only" htmlFor={`cs-code-${classSubjectId}`}>
        {t("Subject code")}
      </label>
      <Input
        id={`cs-code-${classSubjectId}`}
        name="subjectCode"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder={t("Subject code")}
        maxLength={20}
        className="h-9 w-28 rounded-full bg-background px-3 text-xs"
      />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {t("Save code")}
      </Button>
    </form>
  );
}
