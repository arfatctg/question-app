type BadgeVariant = "success" | "danger" | "warning" | "muted" | "outline" | "brand";

export const institutionStatus: Record<
  "ACTIVE" | "SUSPENDED" | "ARCHIVED",
  { label: string; variant: BadgeVariant }
> = {
  ACTIVE: { label: "Active", variant: "success" },
  SUSPENDED: { label: "Suspended", variant: "warning" },
  ARCHIVED: { label: "Archived", variant: "muted" },
};

export const subscriptionStatus: Record<
  "TRIAL" | "ACTIVE" | "PAST_DUE" | "EXPIRED" | "CANCELLED",
  { label: string; variant: BadgeVariant }
> = {
  TRIAL: { label: "Trial", variant: "warning" },
  ACTIVE: { label: "Paid", variant: "success" },
  PAST_DUE: { label: "Past due", variant: "danger" },
  EXPIRED: { label: "Expired", variant: "muted" },
  CANCELLED: { label: "Cancelled", variant: "muted" },
};

export const invoiceStatus: Record<
  "DRAFT" | "OPEN" | "PAID" | "VOID" | "OVERDUE",
  { label: string; variant: BadgeVariant }
> = {
  DRAFT: { label: "Draft", variant: "muted" },
  OPEN: { label: "Open", variant: "warning" },
  PAID: { label: "Paid", variant: "success" },
  VOID: { label: "Void", variant: "muted" },
  OVERDUE: { label: "Overdue", variant: "danger" },
};

export const membershipStatus: Record<
  "INVITED" | "ACTIVE" | "SUSPENDED",
  { label: string; variant: BadgeVariant }
> = {
  ACTIVE: { label: "Active", variant: "success" },
  INVITED: { label: "Invited", variant: "warning" },
  SUSPENDED: { label: "Suspended", variant: "danger" },
};

export const userStatus: Record<
  "ACTIVE" | "INVITED" | "SUSPENDED",
  { label: string; variant: BadgeVariant }
> = {
  ACTIVE: { label: "Active", variant: "success" },
  INVITED: { label: "Invited", variant: "warning" },
  SUSPENDED: { label: "Suspended", variant: "danger" },
};

export const paymentProvider: Record<"MANUAL" | "PIPRAPAY", string> = {
  MANUAL: "Manual",
  PIPRAPAY: "PipraPay",
};

export const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export const bdt = (amount: number) => `৳${amount.toLocaleString("en-BD")}`;
