"use client";

import * as React from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminChangeUserPassword } from "@/lib/master-actions";

export function ChangeUserPasswordDialog({
  userId,
  userName,
  userEmail,
  institutionId,
  requireCurrentPassword = false,
}: {
  userId: string;
  userName: string;
  userEmail: string;
  institutionId?: string;
  requireCurrentPassword?: boolean;
}) {
  const [showCurrent, setShowCurrent] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);

  return (
    <ActionDialog
      trigger={
        <Button variant="ghost" size="sm">
          <KeyRound className="size-3.5" />
          Password
        </Button>
      }
      title={`Change password for ${userName}`}
      description={`Set a new sign-in password for ${userEmail}. At least 8 characters with letters and numbers.`}
      action={adminChangeUserPassword}
      submitLabel="Update password"
    >
      <input type="hidden" name="userId" value={userId} />
      {institutionId ? (
        <input type="hidden" name="institutionId" value={institutionId} />
      ) : null}
      {requireCurrentPassword ? (
        <Field label="Current password" htmlFor={`current-pwd-${userId}`}>
          <div className="relative">
            <Input
              id={`current-pwd-${userId}`}
              name="currentPassword"
              type={showCurrent ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter current password"
              required
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              aria-label={showCurrent ? "Hide password" : "Show password"}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showCurrent ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          </div>
        </Field>
      ) : null}
      <Field label="New password" htmlFor={`new-pwd-${userId}`}>
        <div className="relative">
          <Input
            id={`new-pwd-${userId}`}
            name="newPassword"
            type={showNew ? "text" : "password"}
            minLength={8}
            autoComplete="new-password"
            placeholder="Min. 8 chars (letter + number)"
            required
            className="pr-10"
          />
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            aria-label={showNew ? "Hide password" : "Show password"}
            className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            {showNew ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </button>
        </div>
      </Field>
      <Field label="Confirm new password" htmlFor={`confirm-pwd-${userId}`}>
        <div className="relative">
          <Input
            id={`confirm-pwd-${userId}`}
            name="confirmPassword"
            type={showConfirm ? "text" : "password"}
            minLength={8}
            autoComplete="new-password"
            placeholder="Re-enter new password"
            required
            className="pr-10"
          />
          <button
            type="button"
            onClick={() => setShowConfirm((v) => !v)}
            aria-label={showConfirm ? "Hide password" : "Show password"}
            className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            {showConfirm ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </button>
        </div>
      </Field>
    </ActionDialog>
  );
}
