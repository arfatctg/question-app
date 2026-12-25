import { PLATFORM_DEFAULTS_KEY } from "@/lib/branding";
import { db } from "@/lib/db";
import { requireTenant } from "@/lib/tenant";
import {
  SupportWorkspace,
  type InstitutionTicketItem,
} from "./support-workspace";

export default async function InstitutionSupportPage() {
  const tenant = await requireTenant();

  const [platformRow, rawTickets] = await Promise.all([
    db.platformSetting.findUnique({
      where: { key: PLATFORM_DEFAULTS_KEY },
      select: { value: true },
    }),
    db.supportTicket.findMany({
      where: { institutionId: tenant.institution.id },
      orderBy: [{ lastReplyAt: "desc" }, { createdAt: "desc" }],
      include: {
        createdBy: { select: { name: true, email: true } },
        assignedTo: { select: { name: true, email: true } },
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
    }),
  ]);

  const stored =
    platformRow?.value &&
    typeof platformRow.value === "object" &&
    !Array.isArray(platformRow.value)
      ? (platformRow.value as Record<string, unknown>)
      : {};
  const supportEmail =
    typeof stored.supportEmail === "string" && stored.supportEmail.trim()
      ? stored.supportEmail.trim()
      : null;

  const tickets: InstitutionTicketItem[] = rawTickets.map((t) => ({
    id: t.id,
    ticketNumber: t.ticketNumber,
    subject: t.subject,
    category: t.category,
    priority: t.priority,
    status: t.status,
    lastReplyAt: t.lastReplyAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
    createdByName: t.createdBy.name || t.createdBy.email,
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
    <SupportWorkspace
      tickets={tickets}
      supportEmail={supportEmail}
      institutionName={tenant.institution.name}
    />
  );
}
