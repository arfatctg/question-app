import type { MessageKey } from "@/i18n/translate";

type BadgeVariant = "success" | "danger" | "warning" | "muted" | "outline" | "brand";

export const institutionStatus: Record<
  "ACTIVE" | "SUSPENDED" | "ARCHIVED",
  { label: MessageKey; variant: BadgeVariant }
> = {
  ACTIVE: { label: "Active", variant: "success" },
  SUSPENDED: { label: "Suspended", variant: "warning" },
  ARCHIVED: { label: "Archived", variant: "muted" },
};

export const subscriptionStatus: Record<
  "TRIAL" | "ACTIVE" | "PAST_DUE" | "EXPIRED" | "CANCELLED",
  { label: MessageKey; variant: BadgeVariant }
> = {
  TRIAL: { label: "Trial", variant: "warning" },
  ACTIVE: { label: "Paid", variant: "success" },
  PAST_DUE: { label: "Past due", variant: "danger" },
  EXPIRED: { label: "Expired", variant: "muted" },
  CANCELLED: { label: "Cancelled", variant: "muted" },
};

export const invoiceStatus: Record<
  "DRAFT" | "OPEN" | "PAID" | "VOID" | "OVERDUE",
  { label: MessageKey; variant: BadgeVariant }
> = {
  DRAFT: { label: "Draft", variant: "muted" },
  OPEN: { label: "Open#invoiceStatus", variant: "warning" },
  PAID: { label: "Paid", variant: "success" },
  VOID: { label: "Void", variant: "muted" },
  OVERDUE: { label: "Overdue", variant: "danger" },
};

export const membershipStatus: Record<
  "INVITED" | "ACTIVE" | "SUSPENDED",
  { label: MessageKey; variant: BadgeVariant }
> = {
  ACTIVE: { label: "Active", variant: "success" },
  INVITED: { label: "Invited", variant: "warning" },
  SUSPENDED: { label: "Suspended", variant: "danger" },
};

export const userStatus: Record<
  "ACTIVE" | "INVITED" | "SUSPENDED",
  { label: MessageKey; variant: BadgeVariant }
> = {
  ACTIVE: { label: "Active", variant: "success" },
  INVITED: { label: "Invited", variant: "warning" },
  SUSPENDED: { label: "Suspended", variant: "danger" },
};

export const paymentProvider: Record<"MANUAL" | "PIPRAPAY", MessageKey> = {
  MANUAL: "Manual",
  PIPRAPAY: "PipraPay",
};

export const bdt = (amount: number) => `৳${amount.toLocaleString("en-BD")}`;
