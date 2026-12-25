import { db } from "@/lib/db";
import { requireMasterAccess } from "@/lib/session";
import {
  MasterSupportWorkspace,
  type MasterTicketItem,
} from "./master-support-workspace";

export default async function MasterSupportPage() {
  const session = await requireMasterAccess();

  const rawTickets = await db.supportTicket.findMany({
    orderBy: [{ lastReplyAt: "desc" }, { createdAt: "desc" }],
    take: 250,
    include: {
      institution: { select: { id: true, name: true, phone: true } },
      createdBy: { select: { name: true, email: true } },
      assignedTo: { select: { id: true, name: true, email: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        include: {
          sender: { select: { name: true, email: true } },
          attachments: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              url: true,
              fileName: true,
              mimeType: true,
              sizeBytes: true,
            },
          },
        },
      },
    },
  });

  const tickets: MasterTicketItem[] = rawTickets.map((t) => ({
    id: t.id,
    ticketNumber: t.ticketNumber,
    subject: t.subject,
    category: t.category,
    priority: t.priority,
    status: t.status,
    lastReplyAt: t.lastReplyAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
    institutionId: t.institution.id,
    institutionName: t.institution.name,
    institutionPhone: t.institution.phone,
    createdByName: t.createdBy.name || t.createdBy.email,
    createdByEmail: t.createdBy.email,
    assignedToId: t.assignedTo?.id ?? null,
    assignedToName: t.assignedTo
      ? t.assignedTo.name || t.assignedTo.email
      : null,
    messages: t.messages.map((m) => ({
      id: m.id,
      body: m.body,
      isStaffReply: m.isStaffReply,
      createdAt: m.createdAt.toISOString(),
      senderName: m.sender.name || m.sender.email,
      attachments: m.attachments,
    })),
  }));

  return (
    <MasterSupportWorkspace
      tickets={tickets}
      currentAdminId={session.user.id}
    />
  );
}
