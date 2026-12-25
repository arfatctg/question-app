"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { sanitizeRichHtml } from "@/lib/questions";
import { requireMasterAccess } from "@/lib/session";
import {
  SUPPORT_ALLOWED_MIME_TYPES,
  SUPPORT_MAX_FILE_BYTES,
  SUPPORT_MAX_FILES_PER_MESSAGE,
} from "@/lib/support-uploads";
import { requireTenant } from "@/lib/tenant";

const CATEGORY_VALUES = [
  "GENERAL",
  "BILLING",
  "TECHNICAL",
  "QUESTION_BANK",
  "FEATURE_REQUEST",
] as const;

const PRIORITY_VALUES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;

const STATUS_VALUES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;

const attachmentSchema = z.object({
  url: z
    .string()
    .regex(
      /^\/uploads\/support\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+\.(png|jpg|webp|gif|pdf)$/,
      "Invalid attachment URL.",
    ),
  fileName: z.string().trim().min(1).max(160),
  mimeType: z
    .string()
    .refine((v) => SUPPORT_ALLOWED_MIME_TYPES.has(v), "Unsupported file type."),
  sizeBytes: z.number().int().min(1).max(SUPPORT_MAX_FILE_BYTES),
});

function hasMessageContent(html: string, attachmentsCount: number): boolean {
  const plain = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .trim();
  return plain.length > 0 || attachmentsCount > 0;
}

const createTicketSchema = z.object({
  subject: z.string().trim().min(3, "Subject must be at least 3 characters.").max(160),
  category: z.enum(CATEGORY_VALUES).default("GENERAL"),
  priority: z.enum(PRIORITY_VALUES).default("MEDIUM"),
  message: z.string().max(50000).default(""),
  attachments: z.array(attachmentSchema).max(SUPPORT_MAX_FILES_PER_MESSAGE).default([]),
});

const replyTicketSchema = z.object({
  ticketId: z.string().min(1),
  message: z.string().max(50000).default(""),
  attachments: z.array(attachmentSchema).max(SUPPORT_MAX_FILES_PER_MESSAGE).default([]),
});

const masterReplySchema = z.object({
  ticketId: z.string().min(1),
  message: z.string().max(50000).default(""),
  attachments: z.array(attachmentSchema).max(SUPPORT_MAX_FILES_PER_MESSAGE).default([]),
  status: z.enum(STATUS_VALUES).optional(),
});

const masterUpdateSchema = z.object({
  ticketId: z.string().min(1),
  status: z.enum(STATUS_VALUES).optional(),
  priority: z.enum(PRIORITY_VALUES).optional(),
  assignToMe: z.boolean().optional(),
  unassign: z.boolean().optional(),
});

export type SupportAttachmentInput = z.infer<typeof attachmentSchema>;

export async function createSupportTicketAction(input: {
  subject: string;
  category: (typeof CATEGORY_VALUES)[number];
  priority: (typeof PRIORITY_VALUES)[number];
  message: string;
  attachments?: SupportAttachmentInput[];
}): Promise<{ ok: true; ticketId: string } | { ok: false; error: string }> {
  const tenant = await requireTenant();
  const parsed = createTicketSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid ticket details.",
    };
  }

  const cleanBody = sanitizeRichHtml(parsed.data.message);
  if (!hasMessageContent(cleanBody, parsed.data.attachments.length)) {
    return {
      ok: false,
      error: "Please write a message or attach a file.",
    };
  }

  const now = new Date();
  const ticket = await db.supportTicket.create({
    data: {
      institutionId: tenant.institution.id,
      createdById: tenant.user.id,
      subject: parsed.data.subject,
      category: parsed.data.category,
      priority: parsed.data.priority,
      status: "OPEN",
      lastReplyAt: now,
      messages: {
        create: {
          senderId: tenant.user.id,
          isStaffReply: false,
          body: cleanBody,
          attachments:
            parsed.data.attachments.length > 0
              ? { create: parsed.data.attachments }
              : undefined,
        },
      },
    },
    select: { id: true, ticketNumber: true },
  });

  await recordAudit({
    action: "support.ticket_created",
    entityType: "SupportTicket",
    entityId: ticket.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      ticketNumber: ticket.ticketNumber,
      category: parsed.data.category,
      priority: parsed.data.priority,
    },
  });

  revalidatePath("/support");
  revalidatePath("/master/support");
  return { ok: true, ticketId: ticket.id };
}

export async function replySupportTicketAction(input: {
  ticketId: string;
  message: string;
  attachments?: SupportAttachmentInput[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenant = await requireTenant();
  const parsed = replyTicketSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid reply.",
    };
  }

  const cleanBody = sanitizeRichHtml(parsed.data.message);
  if (!hasMessageContent(cleanBody, parsed.data.attachments.length)) {
    return {
      ok: false,
      error: "Please write a message or attach a file.",
    };
  }

  const existing = await db.supportTicket.findFirst({
    where: {
      id: parsed.data.ticketId,
      institutionId: tenant.institution.id,
    },
    select: { id: true, status: true },
  });
  if (!existing) {
    return { ok: false, error: "Support ticket not found." };
  }

  const now = new Date();
  const reopen = existing.status === "RESOLVED" || existing.status === "CLOSED";

  await db.$transaction([
    db.supportTicketMessage.create({
      data: {
        ticketId: existing.id,
        senderId: tenant.user.id,
        isStaffReply: false,
        body: cleanBody,
        attachments:
          parsed.data.attachments.length > 0
            ? { create: parsed.data.attachments }
            : undefined,
      },
    }),
    db.supportTicket.update({
      where: { id: existing.id },
      data: {
        lastReplyAt: now,
        ...(reopen ? { status: "OPEN", resolvedAt: null, closedAt: null } : {}),
      },
    }),
  ]);

  revalidatePath("/support");
  revalidatePath("/master/support");
  return { ok: true };
}

export async function masterReplySupportTicketAction(input: {
  ticketId: string;
  message: string;
  attachments?: SupportAttachmentInput[];
  status?: (typeof STATUS_VALUES)[number];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireMasterAccess();
  const parsed = masterReplySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid reply.",
    };
  }

  const cleanBody = sanitizeRichHtml(parsed.data.message);
  if (!hasMessageContent(cleanBody, parsed.data.attachments.length)) {
    return {
      ok: false,
      error: "Please write a reply or attach a file.",
    };
  }

  const existing = await db.supportTicket.findUnique({
    where: { id: parsed.data.ticketId },
    select: { id: true, institutionId: true, status: true, assignedToId: true },
  });
  if (!existing) {
    return { ok: false, error: "Support ticket not found." };
  }

  const now = new Date();
  const nextStatus =
    parsed.data.status ??
    (existing.status === "OPEN" ? "IN_PROGRESS" : existing.status);

  await db.$transaction([
    db.supportTicketMessage.create({
      data: {
        ticketId: existing.id,
        senderId: session.user.id,
        isStaffReply: true,
        body: cleanBody,
        attachments:
          parsed.data.attachments.length > 0
            ? { create: parsed.data.attachments }
            : undefined,
      },
    }),
    db.supportTicket.update({
      where: { id: existing.id },
      data: {
        lastReplyAt: now,
        assignedToId: existing.assignedToId ?? session.user.id,
        status: nextStatus,
        resolvedAt:
          nextStatus === "RESOLVED"
            ? now
            : nextStatus === "OPEN" || nextStatus === "IN_PROGRESS"
              ? null
              : undefined,
        closedAt:
          nextStatus === "CLOSED"
            ? now
            : nextStatus === "OPEN" || nextStatus === "IN_PROGRESS"
              ? null
              : undefined,
      },
    }),
  ]);

  await recordAudit({
    action: "support.ticket_replied",
    entityType: "SupportTicket",
    entityId: existing.id,
    institutionId: existing.institutionId,
    actorId: session.user.id,
    metadata: { nextStatus },
  });

  revalidatePath("/master/support");
  revalidatePath("/support");
  return { ok: true };
}

export async function masterUpdateSupportTicketAction(input: {
  ticketId: string;
  status?: (typeof STATUS_VALUES)[number];
  priority?: (typeof PRIORITY_VALUES)[number];
  assignToMe?: boolean;
  unassign?: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireMasterAccess();
  const parsed = masterUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid update." };
  }

  const existing = await db.supportTicket.findUnique({
    where: { id: parsed.data.ticketId },
    select: { id: true, institutionId: true },
  });
  if (!existing) {
    return { ok: false, error: "Support ticket not found." };
  }

  const now = new Date();
  const data: Record<string, unknown> = {};
  if (parsed.data.status) {
    data.status = parsed.data.status;
    if (parsed.data.status === "RESOLVED") {
      data.resolvedAt = now;
    } else if (parsed.data.status === "CLOSED") {
      data.closedAt = now;
    } else {
      data.resolvedAt = null;
      data.closedAt = null;
    }
  }
  if (parsed.data.priority) {
    data.priority = parsed.data.priority;
  }
  if (parsed.data.assignToMe) {
    data.assignedToId = session.user.id;
  } else if (parsed.data.unassign) {
    data.assignedToId = null;
  }

  await db.supportTicket.update({
    where: { id: existing.id },
    data,
  });

  await recordAudit({
    action: "support.ticket_updated",
    entityType: "SupportTicket",
    entityId: existing.id,
    institutionId: existing.institutionId,
    actorId: session.user.id,
    metadata: {
      status: parsed.data.status,
      priority: parsed.data.priority,
      assignToMe: parsed.data.assignToMe,
      unassign: parsed.data.unassign,
    },
  });

  revalidatePath("/master/support");
  revalidatePath("/support");
  return { ok: true };
}
