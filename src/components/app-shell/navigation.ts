import type { MessageKey } from "@/i18n/translate";
import type { PermissionKey } from "@/lib/permissions";

export type NavItem = {
  label: MessageKey;
  href: string;
  exact?: boolean;
  permission?: PermissionKey;
};

/** The same item once its label has been translated for the current locale. */
export type ShellNavItem = Omit<NavItem, "label"> & {
  label: string;
  badgeCount?: number;
};

export const institutionNav: NavItem[] = [
  { label: "Home", href: "/home" },
  { label: "Exam", href: "/exams", permission: "exam.view" },
  { label: "Add Questions", href: "/add", permission: "question.create" },
  { label: "My library", href: "/library", permission: "library.view" },
  { label: "Board Questions", href: "/board-questions", permission: "library.view" },
  { label: "Books", href: "/books", permission: "book.view" },
  { label: "Question Papers", href: "/papers", permission: "paper.view" },
  { label: "Auto Generate Paper", href: "/auto-paper", permission: "paper.create" },
  { label: "Answer Sheets", href: "/answer-sheets", permission: "paper.view" },
  { label: "Students", href: "/students", permission: "exam.view" },
  { label: "Attendance", href: "/attendance", permission: "exam.view" },
  { label: "Results", href: "/results", permission: "exam.view" },
  { label: "Institute", href: "/institute", permission: "institution.view" },
  { label: "Profile", href: "/profile" },
  { label: "Setting", href: "/settings", permission: "settings.view" },
  { label: "Support", href: "/support" },
];

export const masterNav: NavItem[] = [
  { label: "Overview", href: "/master", exact: true },
  {
    label: "Institutions",
    href: "/master/institutions",
    permission: "institution.view",
  },
  {
    label: "Plans",
    href: "/master/plans",
    permission: "subscription.view",
  },
  {
    label: "Subscriptions",
    href: "/master/subscriptions",
    permission: "subscription.view",
  },
  {
    label: "Support Tickets",
    href: "/master/support",
  },
  {
    label: "Taxonomy",
    href: "/master/taxonomy",
    permission: "taxonomy.view",
  },
  {
    label: "Books",
    href: "/master/books",
    permission: "book.view",
  },
  {
    label: "Question Bank",
    href: "/master/questions",
    permission: "question.view",
  },
  {
    label: "Generate",
    href: "/master/generate",
    permission: "question.generate",
  },
  {
    label: "Imports",
    href: "/master/imports",
    permission: "question.import",
  },
  { label: "Staff", href: "/master/staff", permission: "staff.view" },
  { label: "Roles", href: "/master/roles", permission: "role.view" },
  { label: "Audit Log", href: "/master/audit", permission: "audit.view" },
  { label: "Backup", href: "/master/backup", permission: "settings.manage" },
  { label: "Profile", href: "/master/profile" },
  { label: "Settings", href: "/master/settings", permission: "settings.view" },
];
