"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { emptyActionState, type ActionState } from "@/lib/form-state";

type ActionFormProps = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  values?: Record<string, string | number | boolean | undefined>;
  children: React.ReactNode;
  confirm?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  className?: string;
  disabled?: boolean;
};

export function ActionForm({
  action,
  values,
  children,
  confirm,
  variant = "outline",
  size = "sm",
  className,
  disabled,
}: ActionFormProps) {
  const [state, formAction] = React.useActionState(action, emptyActionState);

  React.useEffect(() => {
    if (state.error) toast.error(state.error);
    else if (state.success) toast.success(state.success);
  }, [state]);

  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) {
          event.preventDefault();
        }
      }}
    >
      {Object.entries(values ?? {}).map(([name, value]) =>
        value === undefined ? null : (
          <input
            key={name}
            type="hidden"
            name={name}
            defaultValue={String(value)}
          />
        ),
      )}
      <SubmitButton
        variant={variant}
        size={size}
        disabled={disabled}
      >
        {children}
      </SubmitButton>
    </form>
  );
}

function SubmitButton({
  children,
  variant,
  size,
  disabled,
}: {
  children: React.ReactNode;
  variant: React.ComponentProps<typeof Button>["variant"];
  size: React.ComponentProps<typeof Button>["size"];
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" variant={variant} size={size} disabled={disabled || pending}>
      {pending ? <Loader2 className="animate-spin" /> : null}
      {children}
    </Button>
  );
}
