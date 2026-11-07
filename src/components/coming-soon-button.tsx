"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type ComingSoonButtonProps = React.ComponentProps<typeof Button> & {
  message?: string;
};

function ComingSoonButton({
  message = "This screen will be connected in the next build phase.",
  onClick,
  ...props
}: ComingSoonButtonProps) {
  return (
    <Button
      type="button"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) toast.info(message);
      }}
      {...props}
    />
  );
}

export { ComingSoonButton };
