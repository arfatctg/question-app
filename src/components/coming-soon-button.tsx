"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";

type ComingSoonButtonProps = React.ComponentProps<typeof Button> & {
  message?: string;
};

function ComingSoonButton({ message, onClick, ...props }: ComingSoonButtonProps) {
  const t = useT();
  return (
    <Button
      type="button"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented)
          toast.info(
            message ?? t("This screen will be connected in the next build phase."),
          );
      }}
      {...props}
    />
  );
}

export { ComingSoonButton };
