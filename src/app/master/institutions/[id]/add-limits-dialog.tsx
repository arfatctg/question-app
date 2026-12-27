"use client";

import * as React from "react";
import {
  CreditCard,
  FilePlus2,
  Gift,
  Loader2,
  Mail,
  PlusCircle,
  ScanLine,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { increaseInstitutionLimitsAction } from "@/lib/master-actions";

const PAPER_PRESETS = [0, 5, 10, 25, 50, 100] as const;
const SCAN_PRESETS = [0, 10, 25, 50, 100, 200] as const;

export function AddLimitsDialog({
  institutionId,
  institutionName,
  institutionEmail,
  currentBonusPapers,
  currentBonusScans,
  disabled,
}: {
  institutionId: string;
  institutionName: string;
  institutionEmail: string | null;
  currentBonusPapers: number;
  currentBonusScans: number;
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [extraPapers, setExtraPapers] = React.useState("10");
  const [extraScans, setExtraScans] = React.useState("20");
  const [billingMode, setBillingMode] = React.useState<"FREE" | "PAID">("PAID");
  const [amountBdt, setAmountBdt] = React.useState("");
  const [transactionId, setTransactionId] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [sendEmail, setSendEmail] = React.useState(Boolean(institutionEmail));
  const [pending, startTransition] = React.useTransition();

  const papersNum = Math.max(0, Number.parseInt(extraPapers, 10) || 0);
  const scansNum = Math.max(0, Number.parseInt(extraScans, 10) || 0);
  const amountNum = Math.max(0, Number.parseInt(amountBdt, 10) || 0);

  function handleSave() {
    if (papersNum <= 0 && scansNum <= 0) {
      toast.error("Enter at least 1 extra paper or AI scan to add.");
      return;
    }
    if (billingMode === "PAID") {
      if (amountNum <= 0) {
        toast.error("Enter the paid amount in BDT.");
        return;
      }
      if (!transactionId.trim()) {
        toast.error("Enter the payment transaction ID / reference.");
        return;
      }
    }

    startTransition(async () => {
      const res = await increaseInstitutionLimitsAction({
        institutionId,
        extraPapers: papersNum,
        extraScans: scansNum,
        billingMode,
        amountBdt: billingMode === "PAID" ? amountNum : 0,
        transactionId: billingMode === "PAID" ? transactionId.trim() : "",
        notes,
        sendEmail,
      });
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.invoiceNumber
          ? `Added limits and recorded invoice ${res.invoiceNumber}.`
          : "Extra paper/scan limits added.",
      );
      setOpen(false);
      setAmountBdt("");
      setTransactionId("");
      setNotes("");
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          className="gap-1.5"
        >
          <PlusCircle className="size-4" />
          Add Paper / Scan Limit
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border/60 bg-gradient-to-r from-brand-50/80 via-background to-background px-6 py-4">
          <div className="flex items-center gap-3 pr-8">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand text-brand-foreground shadow-xs">
              <PlusCircle className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold tracking-tight">
                Add Paper / Scan Limit — {institutionName}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs">
                Increase this institution&apos;s current paper or AI scan quota
                (free or paid). Paid top-ups automatically create a Paid Invoice
                and Payment entry.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {currentBonusPapers > 0 || currentBonusScans > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-medium text-emerald-900">
              <span>Current manual top-ups on active subscription:</span>
              {currentBonusPapers > 0 ? (
                <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-emerald-800">
                  +{currentBonusPapers} papers
                </span>
              ) : null}
              {currentBonusScans > 0 ? (
                <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-emerald-800">
                  +{currentBonusScans} AI scans
                </span>
              ) : null}
            </div>
          ) : null}

          {/* 1. Extra Limits */}
          <div className="grid gap-4 rounded-2xl border border-border/70 bg-surface/40 p-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label
                htmlFor="topup-papers"
                className="flex items-center gap-1.5 text-xs font-semibold"
              >
                <FilePlus2 className="size-3.5 text-brand" />
                Extra Question Papers
              </Label>
              <Input
                id="topup-papers"
                type="number"
                min={0}
                max={10000}
                value={extraPapers}
                onChange={(e) => setExtraPapers(e.target.value)}
                className="bg-background"
              />
              <div className="flex flex-wrap gap-1">
                {PAPER_PRESETS.map((n) => (
                  <button
                    key={`p-${n}`}
                    type="button"
                    onClick={() => setExtraPapers(String(n))}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                      papersNum === n
                        ? "bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    +{n}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="topup-scans"
                className="flex items-center gap-1.5 text-xs font-semibold"
              >
                <ScanLine className="size-3.5 text-brand" />
                Extra AI Scans
              </Label>
              <Input
                id="topup-scans"
                type="number"
                min={0}
                max={10000}
                value={extraScans}
                onChange={(e) => setExtraScans(e.target.value)}
                className="bg-background"
              />
              <div className="flex flex-wrap gap-1">
                {SCAN_PRESETS.map((n) => (
                  <button
                    key={`s-${n}`}
                    type="button"
                    onClick={() => setExtraScans(String(n))}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                      scansNum === n
                        ? "bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    +{n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 2. Billing Mode (Paid vs Free) */}
          <div className="space-y-3 rounded-2xl border border-border/70 bg-surface/40 p-4">
            <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Billing Type
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBillingMode("PAID")}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                  billingMode === "PAID"
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-border/70 bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <CreditCard className="size-4" />
                Paid (Record Invoice & Payment)
              </button>
              <button
                type="button"
                onClick={() => setBillingMode("FREE")}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                  billingMode === "FREE"
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-border/70 bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <Gift className="size-4" />
                Free (Complimentary)
              </button>
            </div>

            {billingMode === "PAID" ? (
              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="topup-amount" className="text-xs font-semibold">
                    Amount (BDT)
                  </Label>
                  <Input
                    id="topup-amount"
                    type="number"
                    min={1}
                    placeholder="e.g. 500"
                    value={amountBdt}
                    onChange={(e) => setAmountBdt(e.target.value)}
                    className="bg-background"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="topup-txid" className="text-xs font-semibold">
                    Transaction ID / Reference
                  </Label>
                  <Input
                    id="topup-txid"
                    placeholder="bKash / Nagad / Bank ref"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    className="bg-background"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground sm:col-span-2">
                  This will automatically add a Paid Invoice and Payment entry to
                  &ldquo;Invoices &amp; payments&rdquo; for both Master and the
                  institution.
                </p>
              </div>
            ) : null}
          </div>

          {/* 3. Notes & Email */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="topup-notes" className="text-xs font-semibold">
                Notes (Optional)
              </Label>
              <Input
                id="topup-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason or payment memo"
              />
            </div>
            <div className="flex items-end">
              <label className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-border/70 bg-surface/40 px-3.5 py-2.5 text-xs">
                <Checkbox
                  checked={sendEmail}
                  disabled={!institutionEmail}
                  onCheckedChange={(v) => setSendEmail(v === true)}
                />
                <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">
                  {institutionEmail
                    ? `Email ${institutionEmail}`
                    : "No contact email on institution"}
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-background/95 px-6 py-4 backdrop-blur">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-800">
              +{papersNum} papers · +{scansNum} scans
            </span>
            <span>·</span>
            <span className="font-semibold text-foreground tabular-nums">
              {billingMode === "PAID"
                ? `৳${amountNum.toLocaleString("en-BD")}`
                : "Free (৳0)"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="brand"
              onClick={handleSave}
              disabled={pending || (papersNum <= 0 && scansNum <= 0)}
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              {billingMode === "PAID"
                ? "Add Limits & Record Payment"
                : "Add Free Limits"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
