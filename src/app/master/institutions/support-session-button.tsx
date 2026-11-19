"use client";

import * as React from "react";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import { startSupportSession } from "@/lib/auth-actions";

export function SupportSessionButton({
  institutionId,
  institutionName,
}: {
  institutionId: string;
  institutionName: string;
}) {
  const t = useT();
  const [open, setOpen] = React.useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {t("Open dashboard")}
          <ArrowUpRight />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Open {institution}", { institution: institutionName })}</DialogTitle>
          <DialogDescription>
            {t("You will see this institution's dashboard while still signed in as yourself. The session lasts 8 hours and the reason is saved to the audit log.")}
          </DialogDescription>
        </DialogHeader>
        <form action={startSupportSession} className="flex flex-col gap-4">
          <input type="hidden" name="institutionId" value={institutionId} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={`reason-${institutionId}`}>{t("Reason for access")}</Label>
            <Textarea
              id={`reason-${institutionId}`}
              name="reason"
              required
              minLength={5}
              maxLength={300}
              placeholder={t("e.g. Helping the school with a paper export issue")}
              className="bg-surface"
            />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t("Cancel")}
              </Button>
            </DialogClose>
            <Button type="submit">{t("Open dashboard")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
