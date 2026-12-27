import { getBranding, type Branding } from "@/lib/branding";
import {
  EMAIL_ACTION_TEMPLATES,
  type EmailActionTemplateKey,
} from "@/lib/email-template-keys";
import { env } from "@/lib/env";

export { EMAIL_ACTION_TEMPLATES, type EmailActionTemplateKey };

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};

type InfoRow = { label: string; value: string };

type LayoutOptions = {
  brand: Branding;
  appUrl: string;
  eyebrow: string;
  heading: string;
  intro: string;
  bodyParagraphs?: string[];
  rows?: InfoRow[];
  callout?: { title?: string; body: string; tone?: "neutral" | "success" | "warn" };
  cta?: { label: string; url: string };
  footnote?: string;
};

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function nl2br(value: string): string {
  return esc(value).replace(/\n/g, "<br />");
}

function absoluteUrl(appUrl: string, maybeRelative: string): string {
  if (/^https?:\/\//i.test(maybeRelative)) return maybeRelative;
  const base = appUrl.replace(/\/+$/, "");
  const path = maybeRelative.startsWith("/") ? maybeRelative : `/${maybeRelative}`;
  return `${base}${path}`;
}

function renderEmailLayout(opts: LayoutOptions): string {
  const logoSrc = absoluteUrl(opts.appUrl, opts.brand.logoUrl);
  const year = new Date().getFullYear();

  const paragraphsHtml = (opts.bodyParagraphs ?? [])
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#334155;">${nl2br(p)}</p>`,
    )
    .join("");

  const rowsHtml =
    opts.rows && opts.rows.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;border-collapse:separate;border-spacing:0;background:#f8faf6;border:1px solid #e2ebe0;border-radius:12px;overflow:hidden;">
          ${opts.rows
            .map(
              (r, i) => `<tr>
                <td style="padding:10px 14px;font-size:12px;font-weight:600;color:#64748b;width:38%;vertical-align:top;${i > 0 ? "border-top:1px solid #e7eee5;" : ""}">${esc(r.label)}</td>
                <td style="padding:10px 14px;font-size:13px;font-weight:600;color:#0f172a;vertical-align:top;${i > 0 ? "border-top:1px solid #e7eee5;" : ""}">${nl2br(r.value)}</td>
              </tr>`,
            )
            .join("")}
        </table>`
      : "";

  const calloutStyle =
    opts.callout?.tone === "success"
      ? "background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;"
      : opts.callout?.tone === "warn"
        ? "background:#fffbeb;border:1px solid #fde68a;color:#92400e;"
        : "background:#f8fafc;border:1px solid #e2e8f0;color:#1e293b;";

  const calloutHtml = opts.callout
    ? `<div style="margin:18px 0;padding:14px 16px;border-radius:12px;${calloutStyle}">
        ${opts.callout.title ? `<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px;">${esc(opts.callout.title)}</div>` : ""}
        <div style="font-size:13px;line-height:1.6;">${nl2br(opts.callout.body)}</div>
      </div>`
    : "";

  const ctaHtml = opts.cta
    ? `<div style="margin:24px 0 18px;">
        <a href="${esc(opts.cta.url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#276500;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;padding:12px 26px;border-radius:999px;">
          ${esc(opts.cta.label)}
        </a>
        <p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#64748b;word-break:break-all;">
          If the button does not open, copy and paste this link:<br />
          <a href="${esc(opts.cta.url)}" style="color:#276500;text-decoration:underline;">${esc(opts.cta.url)}</a>
        </p>
      </div>`
    : "";

  const footnoteHtml = opts.footnote
    ? `<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #edf2eb;font-size:12px;line-height:1.6;color:#64748b;">${nl2br(opts.footnote)}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(opts.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f6f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans Bengali',Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f3f6f0;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8df;border-radius:18px;overflow:hidden;box-shadow:0 4px 18px rgba(15,23,42,0.05);">
          <!-- Top Brand Banner -->
          <tr>
            <td style="background:#0d1f04;padding:20px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <a href="${esc(opts.appUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#ffffff;border-radius:10px;padding:6px 12px;text-decoration:none;">
                      <img src="${esc(logoSrc)}" alt="${esc(opts.brand.name)}" height="28" style="display:block;height:28px;width:auto;max-width:160px;object-fit:contain;" />
                    </a>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;background:rgba(255,255,255,0.14);color:#dcfce7;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;padding:5px 11px;border-radius:999px;">
                      ${esc(opts.eyebrow)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px 28px 24px;">
              <h1 style="margin:0 0 12px;font-size:21px;line-height:1.3;font-weight:700;color:#0f172a;">
                ${esc(opts.heading)}
              </h1>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#334155;">
                ${nl2br(opts.intro)}
              </p>
              ${paragraphsHtml}
              ${rowsHtml}
              ${calloutHtml}
              ${ctaHtml}
              ${footnoteHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8faf6;border-top:1px solid #e6ede3;padding:18px 28px;text-align:center;">
              <p style="margin:0 0 8px;font-size:12px;color:#475569;">
                Need help? Contact WhatsApp Support:
                <a href="https://wa.me/8801895641960" style="color:#276500;font-weight:600;text-decoration:none;">+880 1895-641960</a>
              </p>
              <p style="margin:0 0 8px;font-size:11px;color:#64748b;">
                <a href="https://www.youtube.com/playlist?list=PLEjhqTt7r04k" style="color:#475569;text-decoration:none;margin:0 6px;">YouTube Tutorials</a>
                &middot;
                <a href="https://www.facebook.com/share/1JmUgT4TM9" style="color:#475569;text-decoration:none;margin:0 6px;">Facebook</a>
                &middot;
                <a href="${esc(opts.appUrl)}" style="color:#475569;text-decoration:none;margin:0 6px;">${esc(opts.brand.name)}</a>
              </p>
              <p style="margin:0;font-size:11px;color:#94a3b8;">
                &copy; ${year} ${esc(opts.brand.name)}. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function loadEmailContext() {
  const brand = await getBranding();
  const appUrl = env().APP_URL.replace(/\/+$/, "");
  return { brand, appUrl };
}

/* -------------------------------------------------------------------------- */
/* 1. SMTP Connection Test                                                    */
/* -------------------------------------------------------------------------- */
export async function buildSmtpTestEmail(input: {
  host: string;
  port: number;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const subject = `${brand.name} — SMTP Connection Test`;
  const text = `Your SMTP server (${input.host}:${input.port}) is connected and delivering emails from ${brand.name}.`;
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "SMTP Test",
    heading: "SMTP connection is working!",
    intro: `This test message confirms that ${brand.name} successfully connected to your SMTP server and delivered mail.`,
    rows: [
      { label: "SMTP Host", value: input.host },
      { label: "Port", value: String(input.port) },
      { label: "Status", value: "Connected & Verified" },
    ],
    callout: {
      title: "Ready to deliver",
      body: "Password resets, team invitations, payment updates, subscription reminders, and support ticket alerts will now be sent through this SMTP server.",
      tone: "success",
    },
    cta: { label: "Open Master Settings", url: `${appUrl}/master/settings` },
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 2. Password Reset                                                          */
/* -------------------------------------------------------------------------- */
export async function buildPasswordResetEmail(input: {
  name: string;
  resetUrl: string;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const subject = `Reset your ${brand.name} password`;
  const text = `Hello ${input.name},\n\nReset your password with this link (valid for 1 hour):\n${input.resetUrl}\n\nIf you did not request this, you can safely ignore this email.`;
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Security",
    heading: "Reset your password",
    intro: `Hello ${input.name}, we received a request to reset the password for your ${brand.name} account.`,
    callout: {
      title: "Link expires in 1 hour",
      body: "Click the button below to choose a new password. For security, this link can only be used once.",
      tone: "warn",
    },
    cta: { label: "Reset Password", url: input.resetUrl },
    footnote:
      "If you did not request a password reset, no action is needed — your current password remains unchanged.",
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 3. Staff / Teacher Invitation (Institution or Master)                      */
/* -------------------------------------------------------------------------- */
export async function buildTeamInviteEmail(input: {
  institutionName: string;
  roleName: string;
  inviteUrl: string;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const subject = `You are invited to join ${input.institutionName}`;
  const text = `You have been invited to join ${input.institutionName} on ${brand.name} as ${input.roleName}.\n\nAccept your invitation (valid for 7 days):\n${input.inviteUrl}`;
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Invitation",
    heading: `Join ${input.institutionName}`,
    intro: `You have been invited to join ${input.institutionName} on ${brand.name} to collaborate on exams, question papers, and student results.`,
    rows: [
      { label: "Institution", value: input.institutionName },
      { label: "Assigned Role", value: input.roleName },
      { label: "Invitation Validity", value: "7 days" },
    ],
    cta: { label: "Accept Invitation", url: input.inviteUrl },
    footnote:
      "If you were not expecting this invitation, you can safely ignore this message.",
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 4. Subscription Expiry / Renewal Reminder                                  */
/* -------------------------------------------------------------------------- */
export async function buildSubscriptionReminderEmail(input: {
  institutionName: string;
  planName: string;
  periodLabel: string;
  whenLabel: string;
  endDateFormatted: string;
  graceDays: number;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const subject = `${input.institutionName}: ${input.planName} ${input.periodLabel} ends ${input.whenLabel}`;
  const text = [
    `The ${input.planName} ${input.periodLabel} for ${input.institutionName} ends on ${input.endDateFormatted} (${input.whenLabel}).`,
    "",
    `After that date the workspace keeps write access for ${input.graceDays} more days, then becomes read-only. Existing papers can still be viewed, printed, and exported until renewed.`,
    "",
    `Renew here: ${appUrl}/settings/subscription`,
  ].join("\n");
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Renewal Reminder",
    heading: `Your ${input.planName} ${input.periodLabel} ends ${input.whenLabel}`,
    intro: `This is a friendly reminder for ${input.institutionName} regarding your upcoming subscription renewal date.`,
    rows: [
      { label: "Institution", value: input.institutionName },
      { label: "Plan", value: input.planName },
      { label: "Ends On", value: `${input.endDateFormatted} (${input.whenLabel})` },
      { label: "Grace Period", value: `${input.graceDays} days` },
    ],
    callout: {
      title: "What happens after expiry?",
      body: `You keep full write access for ${input.graceDays} grace days. After that, existing question papers can still be viewed, printed, and exported until your plan is renewed.`,
      tone: "warn",
    },
    cta: {
      label: "Manage & Renew Plan",
      url: `${appUrl}/settings/subscription`,
    },
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 5. New Institution Welcome (Self-Registration or Master Onboarding)        */
/* -------------------------------------------------------------------------- */
export async function buildInstitutionWelcomeEmail(input: {
  institutionName: string;
  institutionCode: string;
  adminName: string;
  email: string;
  temporaryPassword?: string | null;
  planSummary?: string | null;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const loginUrl = `${appUrl}/login`;
  const subject = `Welcome to ${brand.name} — ${input.institutionName} is ready`;
  const textLines = [
    `Hello ${input.adminName},`,
    "",
    `Welcome to ${brand.name}! Your workspace for ${input.institutionName} (${input.institutionCode}) is ready.`,
    `Login URL: ${loginUrl}`,
    `Email: ${input.email}`,
  ];
  if (input.temporaryPassword) {
    textLines.push(`Password: ${input.temporaryPassword}`);
  }
  if (input.planSummary) {
    textLines.push(`Plan: ${input.planSummary}`);
  }
  const rows: InfoRow[] = [
    { label: "Institution", value: input.institutionName },
    { label: "Institution ID", value: input.institutionCode },
    { label: "Login Email", value: input.email },
  ];
  if (input.temporaryPassword) {
    rows.push({ label: "Password", value: input.temporaryPassword });
  }
  if (input.planSummary) {
    rows.push({ label: "Plan", value: input.planSummary });
  }

  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Welcome",
    heading: `Welcome to ${brand.name}!`,
    intro: `Hello ${input.adminName}, your institution workspace for ${input.institutionName} has been set up and is ready to use.`,
    bodyParagraphs: [
      "You can start creating exams, building CQ/MCQ/Mixed question papers, scanning printed papers with AI, and generating admit & result cards right away.",
    ],
    rows,
    callout: input.temporaryPassword
      ? {
          title: "Keep your login credentials safe",
          body: "We recommend changing your password from Profile settings after signing in for the first time.",
          tone: "warn",
        }
      : undefined,
    cta: { label: "Open Dashboard", url: loginUrl },
  });
  return { subject, text: textLines.join("\n"), html };
}

/* -------------------------------------------------------------------------- */
/* 6. Master Alert: New Institution Signed Up                                 */
/* -------------------------------------------------------------------------- */
export async function buildMasterNewInstitutionAlertEmail(input: {
  institutionId: string;
  institutionName: string;
  institutionCode: string;
  institutionType: string;
  adminName: string;
  email: string;
  phone: string;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const detailUrl = `${appUrl}/master/institutions/${input.institutionId}`;
  const subject = `[New Registration] ${input.institutionName} (${input.institutionCode})`;
  const text = `A new institution registered on ${brand.name}:\n\nInstitution: ${input.institutionName} (${input.institutionCode})\nType: ${input.institutionType}\nAdmin: ${input.adminName}\nEmail: ${input.email}\nPhone: ${input.phone}\n\nView: ${detailUrl}`;
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "New Signup",
    heading: `New institution registered: ${input.institutionName}`,
    intro: `A new institution account just signed up on ${brand.name}.`,
    rows: [
      { label: "Institution", value: `${input.institutionName} (${input.institutionCode})` },
      { label: "Type", value: input.institutionType },
      { label: "Admin Name", value: input.adminName },
      { label: "Email", value: input.email },
      { label: "Phone", value: input.phone || "—" },
    ],
    cta: { label: "View Institution in Master", url: detailUrl },
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 7. Platform Staff Account Created                                          */
/* -------------------------------------------------------------------------- */
export async function buildPlatformStaffWelcomeEmail(input: {
  name: string;
  email: string;
  roleName: string;
  tempPassword: string;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const loginUrl = `${appUrl}/login?callbackUrl=/master`;
  const subject = `Your ${brand.name} Platform Staff Account`;
  const text = `Hello ${input.name},\n\nA platform staff account has been created for you on ${brand.name} with the role "${input.roleName}".\n\nLogin URL: ${loginUrl}\nEmail: ${input.email}\nTemporary Password: ${input.tempPassword}\n\nPlease change your password after signing in.`;
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Platform Staff",
    heading: "Your platform admin account is ready",
    intro: `Hello ${input.name}, you have been granted platform staff access to ${brand.name}.`,
    rows: [
      { label: "Role", value: input.roleName },
      { label: "Login Email", value: input.email },
      { label: "Temporary Password", value: input.tempPassword },
    ],
    callout: {
      title: "Security reminder",
      body: "Sign in with the temporary password above and update it immediately from your Profile page.",
      tone: "warn",
    },
    cta: { label: "Sign In to Master Console", url: loginUrl },
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 8. Manual Payment Submitted (Alert to Master + Receipt to Institution)     */
/* -------------------------------------------------------------------------- */
export async function buildPaymentSubmittedMasterEmail(input: {
  institutionName: string;
  purchaseSummary: string;
  amountBdt: number;
  transactionId: string;
  submittedBy: string;
  notes?: string | null;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const reviewUrl = `${appUrl}/master/subscriptions`;
  const amount = `৳${input.amountBdt.toLocaleString("en-BD")}`;
  const subject = `[Payment Pending] ${input.institutionName} — ${amount}`;
  const text = `A manual payment request has been submitted on ${brand.name}.\n\nInstitution: ${input.institutionName}\nItem: ${input.purchaseSummary}\nAmount: ${amount}\nTransaction ID: ${input.transactionId}\nSubmitted by: ${input.submittedBy}\n\nReview & approve: ${reviewUrl}`;
  const rows: InfoRow[] = [
    { label: "Institution", value: input.institutionName },
    { label: "Purchase", value: input.purchaseSummary },
    { label: "Amount", value: amount },
    { label: "Transaction ID", value: input.transactionId },
    { label: "Submitted By", value: input.submittedBy },
  ];
  if (input.notes) rows.push({ label: "Notes", value: input.notes });

  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Pending Payment",
    heading: `Manual payment received from ${input.institutionName}`,
    intro: `Please verify the transaction reference below and approve the subscription or credits in Master Console.`,
    rows,
    cta: { label: "Review Pending Payments", url: reviewUrl },
  });
  return { subject, text, html };
}

export async function buildPaymentSubmittedInstitutionEmail(input: {
  institutionName: string;
  purchaseSummary: string;
  amountBdt: number;
  transactionId: string;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const amount = `৳${input.amountBdt.toLocaleString("en-BD")}`;
  const subject = `${brand.name} — Payment Request Received (${amount})`;
  const text = `Thank you! We received your payment submission for ${input.institutionName}.\n\nPurchase: ${input.purchaseSummary}\nAmount: ${amount}\nTransaction ID: ${input.transactionId}\n\nOur team will verify your payment and activate your plan shortly.`;
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Billing",
    heading: "Payment request received",
    intro: `Thank you! We have received your manual payment details for ${input.institutionName}. Our team will verify and activate it shortly.`,
    rows: [
      { label: "Institution", value: input.institutionName },
      { label: "Purchase", value: input.purchaseSummary },
      { label: "Amount", value: amount },
      { label: "Transaction ID", value: input.transactionId },
      { label: "Status", value: "Pending Verification" },
    ],
    cta: {
      label: "View Billing Status",
      url: `${appUrl}/settings/subscription`,
    },
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 9. Payment Approved & Subscription / Credits Activated                     */
/* -------------------------------------------------------------------------- */
export async function buildPaymentApprovedEmail(input: {
  institutionName: string;
  purchaseSummary: string;
  amountBdt: number;
  invoiceNumber?: string | null;
  validUntilFormatted?: string | null;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const amount = `৳${input.amountBdt.toLocaleString("en-BD")}`;
  const subject = `${brand.name} — Payment Approved & Activated`;
  const textLines = [
    `Great news! Your payment for ${input.institutionName} has been approved and activated.`,
    "",
    `Item: ${input.purchaseSummary}`,
    `Amount Paid: ${amount}`,
  ];
  if (input.invoiceNumber) textLines.push(`Invoice: ${input.invoiceNumber}`);
  if (input.validUntilFormatted)
    textLines.push(`Active Until: ${input.validUntilFormatted}`);

  const rows: InfoRow[] = [
    { label: "Institution", value: input.institutionName },
    { label: "Activated Item", value: input.purchaseSummary },
    { label: "Amount Paid", value: amount },
  ];
  if (input.invoiceNumber)
    rows.push({ label: "Invoice Number", value: input.invoiceNumber });
  if (input.validUntilFormatted)
    rows.push({ label: "Active Until", value: input.validUntilFormatted });

  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Payment Approved",
    heading: "Your plan is now active!",
    intro: `Your payment for ${input.institutionName} has been verified and activated.`,
    rows,
    callout: {
      title: "Ready to go",
      body: "All features and allowances included in your purchase are immediately available in your dashboard.",
      tone: "success",
    },
    cta: {
      label: "Go to Subscription & Invoices",
      url: `${appUrl}/settings/subscription`,
    },
  });
  return { subject, text: textLines.join("\n"), html };
}

/* -------------------------------------------------------------------------- */
/* 9b. Custom Trial Activated                                                 */
/* -------------------------------------------------------------------------- */
export async function buildTrialActivatedEmail(input: {
  institutionName: string;
  days: number;
  endsAtFormatted: string;
  accessSummary: string;
  limitsSummary: string;
  modulesSummary: string;
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const subject = `${brand.name} — Your ${input.days}-Day Free Trial is Active!`;
  const text = [
    `Great news! A ${input.days}-day free trial has been activated for ${input.institutionName}.`,
    "",
    `Ends On: ${input.endsAtFormatted}`,
    `Class Access: ${input.accessSummary}`,
    `Usage Limits: ${input.limitsSummary}`,
    `Included Modules: ${input.modulesSummary}`,
    "",
    `Sign in: ${appUrl}/login`,
  ].join("\n");
  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: "Free Trial Active",
    heading: `Your ${input.days}-day free trial is live!`,
    intro: `We have activated a custom ${input.days}-day trial workspace for ${input.institutionName} on ${brand.name}.`,
    rows: [
      { label: "Institution", value: input.institutionName },
      { label: "Trial Duration", value: `${input.days} days (until ${input.endsAtFormatted})` },
      { label: "Classes & Subjects", value: input.accessSummary },
      { label: "Limits", value: input.limitsSummary },
      { label: "Enabled Modules", value: input.modulesSummary },
    ],
    callout: {
      title: "Start building right away",
      body: "Sign in to explore the question bank, build question papers, and test the features enabled in your trial.",
      tone: "success",
    },
    cta: { label: "Open Dashboard", url: `${appUrl}/login` },
  });
  return { subject, text, html };
}

/* -------------------------------------------------------------------------- */
/* 10. Support Tickets (Created & Replied / Resolved)                         */
/* -------------------------------------------------------------------------- */
function stripHtmlPreview(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, 600);
}

export async function buildSupportTicketCreatedEmail(input: {
  ticketNumber: number;
  subject: string;
  category: string;
  priority: string;
  institutionName: string;
  createdByName: string;
  messageBody: string;
  recipient: "master" | "institution";
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const preview = stripHtmlPreview(input.messageBody) || "(Attachment only)";
  const isMaster = input.recipient === "master";
  const url = isMaster ? `${appUrl}/master/support` : `${appUrl}/support`;
  const emailSubject = isMaster
    ? `[Ticket #${input.ticketNumber}] ${input.subject} — ${input.institutionName}`
    : `Support Ticket #${input.ticketNumber} Received — ${input.subject}`;

  const text = isMaster
    ? `New support ticket #${input.ticketNumber} from ${input.institutionName} (${input.createdByName}):\n\nSubject: ${input.subject}\nCategory: ${input.category} | Priority: ${input.priority}\n\n${preview}\n\nRespond here: ${url}`
    : `Hello ${input.createdByName},\n\nWe have received your support ticket #${input.ticketNumber}: "${input.subject}". Our team will respond shortly.\n\nView ticket: ${url}`;

  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: `Ticket #${input.ticketNumber}`,
    heading: isMaster
      ? `New support ticket: ${input.subject}`
      : `We received your support ticket (#${input.ticketNumber})`,
    intro: isMaster
      ? `${input.createdByName} from ${input.institutionName} submitted a new support ticket.`
      : `Hello ${input.createdByName}, thank you for contacting ${brand.name} Support. Our team has received your ticket and will reply shortly.`,
    rows: [
      { label: "Ticket #", value: `#${input.ticketNumber}` },
      { label: "Institution", value: input.institutionName },
      { label: "Category", value: input.category },
      { label: "Priority", value: input.priority },
    ],
    callout: {
      title: "Message",
      body: preview,
      tone: "neutral",
    },
    cta: {
      label: isMaster ? "Open Ticket in Master" : "View Your Ticket",
      url,
    },
  });
  return { subject: emailSubject, text, html };
}

export async function buildSupportTicketReplyEmail(input: {
  ticketNumber: number;
  subject: string;
  institutionName: string;
  senderName: string;
  replyBody: string;
  status: string;
  recipient: "master" | "institution";
}): Promise<RenderedEmail> {
  const { brand, appUrl } = await loadEmailContext();
  const preview = stripHtmlPreview(input.replyBody) || "(Attachment only)";
  const isMaster = input.recipient === "master";
  const isResolved = input.status === "RESOLVED";
  const url = isMaster ? `${appUrl}/master/support` : `${appUrl}/support`;

  const emailSubject = isMaster
    ? `[Ticket #${input.ticketNumber} Reply] ${input.subject} — ${input.institutionName}`
    : isResolved
      ? `Ticket #${input.ticketNumber} Resolved — ${input.subject}`
      : `New Reply on Ticket #${input.ticketNumber} — ${input.subject}`;

  const text = `${input.senderName} replied to Ticket #${input.ticketNumber} (${input.subject}):\n\n${preview}\n\nStatus: ${input.status}\nView thread: ${url}`;

  const html = renderEmailLayout({
    brand,
    appUrl,
    eyebrow: isResolved ? "Ticket Resolved" : `Ticket #${input.ticketNumber}`,
    heading: isResolved
      ? `Ticket #${input.ticketNumber} has been marked resolved`
      : `New reply on Ticket #${input.ticketNumber}`,
    intro: isMaster
      ? `${input.senderName} (${input.institutionName}) posted a follow-up reply.`
      : `${input.senderName} from ${brand.name} Support replied to your ticket "${input.subject}".`,
    rows: [
      { label: "Ticket #", value: `#${input.ticketNumber}` },
      { label: "Subject", value: input.subject },
      { label: "Status", value: input.status.replace("_", " ") },
    ],
    callout: {
      title: `Reply from ${input.senderName}`,
      body: preview,
      tone: isResolved ? "success" : "neutral",
    },
    cta: {
      label: isMaster ? "Reply in Master Console" : "View & Reply to Ticket",
      url,
    },
  });
  return { subject: emailSubject, text, html };
}

/* -------------------------------------------------------------------------- */
/* Temporary Builder for Testing Every Email Action                           */
/* -------------------------------------------------------------------------- */
export async function buildSampleEmailForAction(
  key: EmailActionTemplateKey,
): Promise<RenderedEmail> {
  const appUrl = env().APP_URL.replace(/\/+$/, "");
  switch (key) {
    case "smtp_test":
      return buildSmtpTestEmail({ host: "smtp.resend.com", port: 465 });
    case "password_reset":
      return buildPasswordResetEmail({
        name: "Edu N Exam",
        resetUrl: `${appUrl}/reset-password?token=sample-reset-token`,
      });
    case "team_invite":
      return buildTeamInviteEmail({
        institutionName: "Sunrise High School",
        roleName: "Senior Teacher",
        inviteUrl: `${appUrl}/accept-invite?token=sample-invite-token`,
      });
    case "subscription_reminder":
      return buildSubscriptionReminderEmail({
        institutionName: "Sunrise High School",
        planName: "Standard Plan",
        periodLabel: "subscription",
        whenLabel: "in 7 days",
        endDateFormatted: "3 January 2027",
        graceDays: 7,
      });
    case "institution_welcome":
      return buildInstitutionWelcomeEmail({
        institutionName: "Sunrise High School",
        institutionCode: "SHS-2026-001",
        adminName: "Principal Md. Karim",
        email: "principal@sunrise.edu.bd",
      });
    case "institution_onboarded":
      return buildInstitutionWelcomeEmail({
        institutionName: "Motijheel Ideal School",
        institutionCode: "INS-2026-0042",
        adminName: "Md. Hasan",
        email: "admin@motijheel.edu.bd",
        temporaryPassword: "SamplePass#2026",
        planSummary: "Standard Bundle (14-day trial)",
      });
    case "master_new_institution":
      return buildMasterNewInstitutionAlertEmail({
        institutionId: "sample-id",
        institutionName: "Sunrise High School",
        institutionCode: "SHS-2026-001",
        institutionType: "School & College",
        adminName: "Principal Md. Karim",
        email: "principal@sunrise.edu.bd",
        phone: "+8801711000000",
      });
    case "platform_staff_welcome":
      return buildPlatformStaffWelcomeEmail({
        name: "Nadia Islam",
        email: "nadia@edunexam.com",
        roleName: "Support Manager",
        tempPassword: "TempStaff#9821",
      });
    case "payment_submitted_master":
      return buildPaymentSubmittedMasterEmail({
        institutionName: "Sunrise High School",
        purchaseSummary: "Standard Bundle (Play–5, 6–10) + Result Card",
        amountBdt: 9500,
        transactionId: "BKASH-TXN-88412A",
        submittedBy: "principal@sunrise.edu.bd",
        notes: "Paid via bKash merchant",
      });
    case "payment_submitted_institution":
      return buildPaymentSubmittedInstitutionEmail({
        institutionName: "Sunrise High School",
        purchaseSummary: "Standard Bundle (Play–5, 6–10) + Result Card",
        amountBdt: 9500,
        transactionId: "BKASH-TXN-88412A",
      });
    case "payment_approved":
      return buildPaymentApprovedEmail({
        institutionName: "Sunrise High School",
        purchaseSummary: "Standard Bundle (Play–5, 6–10) + Result Card",
        amountBdt: 9500,
        invoiceNumber: "INV-2026-001024",
        validUntilFormatted: "27 December 2027",
      });
    case "trial_activated":
      return buildTrialActivatedEmail({
        institutionName: "Sunrise High School",
        days: 14,
        endsAtFormatted: "10 January 2027",
        accessSummary: "Play–5, 6–10",
        limitsSummary: "Up to 10 question papers · Up to 10 AI scans",
        modulesSummary:
          "Question Builder, Auto Generate Paper, AI Scanner, Answer Sheet Generator, Result Card Module",
      });
    case "support_ticket_created_master":
      return buildSupportTicketCreatedEmail({
        ticketNumber: 104,
        subject: "Need help importing Class 8 Physics questions",
        category: "Question Bank",
        priority: "HIGH",
        institutionName: "Sunrise High School",
        createdByName: "Md. Rahim",
        messageBody:
          "We uploaded 3 pages from our printed exam paper and wanted to verify the diagram crop quality.",
        recipient: "master",
      });
    case "support_ticket_created_institution":
      return buildSupportTicketCreatedEmail({
        ticketNumber: 104,
        subject: "Need help importing Class 8 Physics questions",
        category: "Question Bank",
        priority: "HIGH",
        institutionName: "Sunrise High School",
        createdByName: "Md. Rahim",
        messageBody:
          "We uploaded 3 pages from our printed exam paper and wanted to verify the diagram crop quality.",
        recipient: "institution",
      });
    case "support_ticket_reply_institution":
      return buildSupportTicketReplyEmail({
        ticketNumber: 104,
        subject: "Need help importing Class 8 Physics questions",
        institutionName: "Sunrise High School",
        senderName: "EDUnEXAM Support",
        replyBody:
          "We reviewed your pages and enabled enhanced diagram cropping. Please try again and let us know if you need anything else!",
        status: "RESOLVED",
        recipient: "institution",
      });
    case "support_ticket_reply_master":
      return buildSupportTicketReplyEmail({
        ticketNumber: 104,
        subject: "Need help importing Class 8 Physics questions",
        institutionName: "Sunrise High School",
        senderName: "Md. Rahim",
        replyBody:
          "Thanks! It works smoothly now. Just one follow-up about exporting the PDF in 2-column layout.",
        status: "OPEN",
        recipient: "master",
      });
  }
}
