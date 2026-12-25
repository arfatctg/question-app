"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requireMasterAccess } from "@/lib/session";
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

const createTicketSchema = z.object({
  subject: z.string().trim().min(3, "Subject must be at least 3 characters.").max(160),
  category: z.enum(CATEGORY_VALUES).default("GENERAL"),
  priority: z.enum(PRIORITY_VALUES).default("MEDIUM"),
  message: z.string().trim().min(5, "Message must be at least 5 characters.").max(5000),
});

const replyTicketSchema = z.object({
  ticketId: z.string().min(1),
  message: z.string().trim().min(1, "Message cannot be empty.").max(5000),
});

const masterReplySchema = z.object({
  ticketId: z.string().min(1),
  message: z.string().trim().min(1, "Reply cannot be empty.").max(5000),
  status: z.enum(STATUS_VALUES).optional(),
});

const masterUpdateSchema = z.object({
  ticketId: z.string().min(1),
  status: z.enum(STATUS_VALUES).optional(),
  priority: z.enum(PRIORITY_VALUES).optional(),
  assignToMe: z.boolean().optional(),
  unassign: z.boolean().optional(),
});

export async function createSupportTicketAction(input: {
  subject: string;
  category: (typeof CATEGORY_VALUES)[number];
  priority: (typeof PRIORITY_VALUES)[number];
  message: string;
}): Promise<{ ok: true; ticketId: string } | { ok: false; error: string }> {
  const tenant = await requireTenant();
  const parsed = createTicketSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid ticket details.",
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
          body: parsed.data.message,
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
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenant = await requireTenant();
  const parsed = replyTicketSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid reply.",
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
        body: parsed.data.message,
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
        body: parsed.data.message,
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
