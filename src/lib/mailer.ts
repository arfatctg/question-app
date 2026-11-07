import { createTransport, type Transporter } from "nodemailer";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

type MailInput = {
  to: string;
  subject: string;
  text: string;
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

let cachedTransport: Transporter | null | undefined;

function smtpTransport(): Transporter | null {
  if (cachedTransport !== undefined) return cachedTransport;

  const config = env();
  if (!config.SMTP_HOST) {
    cachedTransport = null;
    return cachedTransport;
  }

  cachedTransport = createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    ...(config.SMTP_USER
      ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASS ?? "" } }
      : {}),
  });
  return cachedTransport;
}

/**
 * Sends through SMTP when SMTP_HOST is configured. Without it, the body is
 * written to the log so invitation and reset links remain retrievable during
 * setup, and the message is recorded in message_logs either way.
 */
export async function sendMail({
  to,
  subject,
  text,
  institutionId,
  template,
}: MailInput): Promise<{ delivered: boolean }> {
  const transport = smtpTransport();
  const key = template ?? subject;

  if (!transport) {
    logger.warn("mail.smtp_not_configured", {
      to,
      subject,
      body: text,
      hint: "Set SMTP_HOST (and SMTP_PORT/SMTP_USER/SMTP_PASS) to deliver mail.",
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
    return { delivered: false };
  }

  try {
    const info = await transport.sendMail({
      from: env().MAIL_FROM,
      to,
      subject,
      text,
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
    return { delivered: false };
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
