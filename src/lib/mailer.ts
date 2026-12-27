import { createTransport, type Transporter } from "nodemailer";
import { PLATFORM_DEFAULTS_KEY } from "@/lib/branding";
import { db } from "@/lib/db";
import { buildSmtpTestEmail } from "@/lib/email-templates";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { decryptSecret } from "@/lib/secrets";

type MailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  institutionId?: string;
  /** Overrides the dedupe key stored in message_logs.template. */
  template?: string;
};

type SmsInput = {
  to: string;
  text: string;
  institutionId?: string;
  template?: string;
};

export type StoredSmtpSetting = {
  preset?: string;
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  passEnc?: string;
  passLast4?: string | null;
  from?: string;
};

type ResolvedSmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
};

let cachedTransport:
  | { transport: Transporter; from: string }
  | null
  | undefined;

export function resetSmtpTransportCache() {
  cachedTransport = undefined;
}

async function resolveSmtpConfig(): Promise<ResolvedSmtpConfig | null> {
  try {
    const row = await db.platformSetting.findUnique({
      where: { key: "platform.smtp" },
      select: { value: true },
    });
    const stored =
      row?.value && typeof row.value === "object" && !Array.isArray(row.value)
        ? (row.value as StoredSmtpSetting)
        : null;

    if (stored?.host?.trim()) {
      const pass = stored.passEnc ? decryptSecret(stored.passEnc) : "";
      return {
        host: stored.host.trim(),
        port: Number(stored.port) || 587,
        secure: Boolean(stored.secure),
        user: stored.user?.trim() ?? "",
        pass,
        from: stored.from?.trim() || env().MAIL_FROM,
      };
    }
  } catch (error) {
    logger.error("mail.load_db_smtp_failed", error);
  }

  const config = env();
  if (!config.SMTP_HOST) return null;
  return {
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    user: config.SMTP_USER ?? "",
    pass: config.SMTP_PASS ?? "",
    from: config.MAIL_FROM,
  };
}

function buildTransport(cfg: ResolvedSmtpConfig): Transporter {
  return createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    ...(cfg.user ? { auth: { user: cfg.user, pass: cfg.pass } } : {}),
  });
}

async function smtpTransport(): Promise<{
  transport: Transporter;
  from: string;
} | null> {
  if (cachedTransport !== undefined) return cachedTransport;
  const cfg = await resolveSmtpConfig();
  if (!cfg) {
    cachedTransport = null;
    return null;
  }
  cachedTransport = {
    transport: buildTransport(cfg),
    from: cfg.from,
  };
  return cachedTransport;
}

export async function getPlatformSupportEmail(): Promise<string | null> {
  try {
    const row = await db.platformSetting.findUnique({
      where: { key: PLATFORM_DEFAULTS_KEY },
      select: { value: true },
    });
    const stored =
      row?.value && typeof row.value === "object" && !Array.isArray(row.value)
        ? (row.value as Record<string, unknown>)
        : null;
    const email =
      typeof stored?.supportEmail === "string"
        ? stored.supportEmail.trim()
        : "";
    return email || null;
  } catch {
    return null;
  }
}

export async function verifyAndSendTestMail(to: string): Promise<
  | { ok: true; messageId: string; host: string }
  | { ok: false; error: string }
> {
  const cfg = await resolveSmtpConfig();
  if (!cfg) {
    return {
      ok: false,
      error: "SMTP is not configured. Save your SMTP host and credentials first.",
    };
  }

  const transport = buildTransport(cfg);
  try {
    await transport.verify();
    const tpl = await buildSmtpTestEmail({ host: cfg.host, port: cfg.port });
    const info = await transport.sendMail({
      from: cfg.from,
      to,
      subject: tpl.subject,
      text: tpl.text,
      html: tpl.html,
    });
    return {
      ok: true,
      messageId: info.messageId || "sent",
      host: cfg.host,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message };
  }
}

/**
 * Sends through SMTP when configured in platform settings or env. Without it,
 * the body is written to the log so invitation and reset links remain
 * retrievable during setup, and the message is recorded in message_logs.
 */
export async function sendMail({
  to,
  subject,
  text,
  html,
  institutionId,
  template,
}: MailInput): Promise<{ delivered: boolean; error?: string }> {
  const resolved = await smtpTransport();
  const key = template ?? subject;

  if (!resolved) {
    logger.warn("mail.smtp_not_configured", {
      to,
      subject,
      body: text,
      hint: "Configure SMTP in Master Settings or set SMTP_HOST env.",
    });
    await db.messageLog.create({
      data: {
        institutionId,
        channel: "EMAIL",
        recipient: to,
        template: key,
        status: "QUEUED",
        error: "SMTP is not configured; message was only logged.",
      },
    });
    return { delivered: false, error: "SMTP is not configured." };
  }

  try {
    const info = await resolved.transport.sendMail({
      from: resolved.from,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
    });
    logger.info("mail.sent", {
      to,
      subject,
      messageId: info.messageId,
      response: info.response,
    });
    await db.messageLog.create({
      data: {
        institutionId,
        channel: "EMAIL",
        recipient: to,
        template: key,
        status: "SENT",
        providerRef: info.messageId,
        sentAt: new Date(),
      },
    });
    return { delivered: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("mail.failed", { to, subject, error: message });
    await db.messageLog.create({
      data: {
        institutionId,
        channel: "EMAIL",
        recipient: to,
        template: key,
        status: "FAILED",
        error: message,
      },
    });
    return { delivered: false, error: message };
  }
}

/** No SMS gateway is wired yet; messages are recorded the same way as mail. */
export async function sendSms({ to, text, institutionId, template }: SmsInput) {
  logger.info("sms.outbound", { to, body: text });

  await db.messageLog.create({
    data: {
      institutionId,
      channel: "SMS",
      recipient: to,
      template: template ?? null,
      status: "SENT",
      sentAt: new Date(),
    },
  });
}
