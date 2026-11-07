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
import { startSupportSession } from "@/lib/auth-actions";

export function SupportSessionButton({
  institutionId,
  institutionName,
}: {
  institutionId: string;
  institutionName: string;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Open dashboard
          <ArrowUpRight />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open {institutionName}</DialogTitle>
          <DialogDescription>
            You will see this institution&apos;s dashboard while still signed in
            as yourself. The session lasts 8 hours and the reason is saved to the
            audit log.
          </DialogDescription>
        </DialogHeader>
        <form action={startSupportSession} className="flex flex-col gap-4">
          <input type="hidden" name="institutionId" value={institutionId} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={`reason-${institutionId}`}>Reason for access</Label>
            <Textarea
              id={`reason-${institutionId}`}
              name="reason"
              required
              minLength={5}
              maxLength={300}
              placeholder="e.g. Helping the school with a paper export issue"
              className="bg-surface"
            />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit">Open dashboard</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
