export const EMAIL_ACTION_TEMPLATES = [
  { key: "smtp_test", label: "SMTP Connection Test" },
  { key: "password_reset", label: "Password Reset (Forgot Password)" },
  { key: "team_invite", label: "Staff / Teacher Invitation" },
  { key: "subscription_reminder", label: "Subscription Expiry Reminder" },
  {
    key: "institution_welcome",
    label: "New Institution Welcome (Self-Registration)",
  },
  {
    key: "institution_onboarded",
    label: "Master Onboarded Institution (with Password)",
  },
  {
    key: "master_new_institution",
    label: "Master Alert: New Institution Signup",
  },
  {
    key: "platform_staff_welcome",
    label: "Platform Staff Created (Temp Password)",
  },
  {
    key: "payment_submitted_master",
    label: "Master Alert: Manual Payment Submitted",
  },
  {
    key: "payment_submitted_institution",
    label: "Institution Receipt: Payment Submitted",
  },
  { key: "payment_approved", label: "Payment Approved & Plan Activated" },
  { key: "trial_activated", label: "Custom Trial Activated for Institution" },
  {
    key: "support_ticket_created_master",
    label: "Master Alert: New Support Ticket",
  },
  {
    key: "support_ticket_created_institution",
    label: "Institution Confirmation: Ticket Opened",
  },
  {
    key: "support_ticket_reply_institution",
    label: "Institution Alert: Staff Replied / Resolved",
  },
  {
    key: "support_ticket_reply_master",
    label: "Master Alert: Institution Replied to Ticket",
  },
] as const;

export type EmailActionTemplateKey =
  (typeof EMAIL_ACTION_TEMPLATES)[number]["key"];
