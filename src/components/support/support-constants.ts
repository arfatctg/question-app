export type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TicketCategory =
  | "GENERAL"
  | "BILLING"
  | "TECHNICAL"
  | "QUESTION_BANK"
  | "FEATURE_REQUEST";

export const TICKET_STATUS_META: Record<
  TicketStatus,
  { label: string; badgeClass: string }
> = {
  OPEN: {
    label: "Open",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
  },
  IN_PROGRESS: {
    label: "In Progress",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
  },
  RESOLVED: {
    label: "Resolved",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  CLOSED: {
    label: "Closed",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export const TICKET_PRIORITY_META: Record<
  TicketPriority,
  { label: string; badgeClass: string }
> = {
  LOW: {
    label: "Low",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  MEDIUM: {
    label: "Medium",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  HIGH: {
    label: "High",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-200",
  },
  URGENT: {
    label: "Urgent",
    badgeClass: "bg-red-100 text-red-800 border-red-200",
  },
};

export const TICKET_CATEGORY_LABEL: Record<TicketCategory, string> = {
  GENERAL: "General",
  BILLING: "Billing & Subscription",
  TECHNICAL: "Technical Issue",
  QUESTION_BANK: "Question Bank",
  FEATURE_REQUEST: "Feature Request",
};

export function formatTicketDate(iso: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
