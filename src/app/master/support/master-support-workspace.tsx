"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Search,
  Send,
  Ticket,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import {
  SupportAttachmentList,
  SupportAttachmentUploader,
  SupportRichBody,
  type SupportAttachmentItem,
} from "@/components/support/support-attachments";
import {
  formatTicketDate,
  TICKET_CATEGORY_LABEL,
  TICKET_PRIORITY_META,
  TICKET_STATUS_META,
  type TicketCategory,
  type TicketPriority,
  type TicketStatus,
} from "@/components/support/support-constants";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  masterReplySupportTicketAction,
  masterUpdateSupportTicketAction,
} from "@/lib/support-actions";
import { cn } from "@/lib/utils";

export type MasterTicketMessage = {
  id: string;
  body: string;
  isStaffReply: boolean;
  createdAt: string;
  senderName: string;
  attachments: SupportAttachmentItem[];
};

export type MasterTicketItem = {
  id: string;
  ticketNumber: number;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  lastReplyAt: string;
  createdAt: string;
  institutionId: string;
  institutionName: string;
  institutionPhone: string | null;
  createdByName: string;
  createdByEmail: string;
  assignedToId: string | null;
  assignedToName: string | null;
  messages: MasterTicketMessage[];
};

const STATUS_FILTERS: Array<{ value: "ALL" | TicketStatus; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In Progress" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "CLOSED", label: "Closed" },
];

export function MasterSupportWorkspace({
  tickets,
  currentAdminId,
}: {
  tickets: MasterTicketItem[];
  currentAdminId: string;
}) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | TicketStatus>(
    "ALL",
  );
  const [priorityFilter, setPriorityFilter] = React.useState<
    "ALL" | TicketPriority
  >("ALL");
  const [search, setSearch] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(
    tickets[0]?.id ?? null,
  );

  const [replyText, setReplyText] = React.useState("");
  const [replyAttachments, setReplyAttachments] = React.useState<
    SupportAttachmentItem[]
  >([]);
  const [replyEditorKey, setReplyEditorKey] = React.useState(0);
  const [busy, setBusy] = React.useState(false);

  const stats = React.useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let resolved = 0;
    for (const t of tickets) {
      if (t.status === "OPEN") open++;
      else if (t.status === "IN_PROGRESS") inProgress++;
      else if (t.status === "RESOLVED") resolved++;
    }
    return { open, inProgress, resolved, total: tickets.length };
  }, [tickets]);

  const filteredTickets = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (statusFilter !== "ALL" && ticket.status !== statusFilter) {
        return false;
      }
      if (priorityFilter !== "ALL" && ticket.priority !== priorityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ticket.subject.toLowerCase().includes(q) ||
        ticket.institutionName.toLowerCase().includes(q) ||
        ticket.createdByEmail.toLowerCase().includes(q) ||
        ticket.createdByName.toLowerCase().includes(q) ||
        `#${ticket.ticketNumber}`.includes(q)
      );
    });
  }, [tickets, statusFilter, priorityFilter, search]);

  const selectedTicket = React.useMemo(
    () =>
      filteredTickets.find((t) => t.id === selectedId) ??
      tickets.find((t) => t.id === selectedId) ??
      filteredTickets[0] ??
      null,
    [filteredTickets, tickets, selectedId],
  );

  async function handleUpdate(patch: {
    status?: TicketStatus;
    priority?: TicketPriority;
    assignToMe?: boolean;
    unassign?: boolean;
  }) {
    if (!selectedTicket || busy) return;
    setBusy(true);
    try {
      const res = await masterUpdateSupportTicketAction({
        ticketId: selectedTicket.id,
        ...patch,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Ticket updated.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleReply(resolveAfterReply = false) {
    if (!selectedTicket || busy) return;
    setBusy(true);
    try {
      const res = await masterReplySupportTicketAction({
        ticketId: selectedTicket.id,
        message: replyText,
        attachments: replyAttachments,
        status: resolveAfterReply ? "RESOLVED" : undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        resolveAfterReply ? "Reply sent and ticket resolved." : "Reply sent.",
      );
      setReplyText("");
      setReplyAttachments([]);
      setReplyEditorKey((k) => k + 1);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Support Tickets</h1>
        <p className="text-sm text-muted-foreground">
          Manage, assign, and respond to support tickets submitted by
          institutions.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Open</div>
          <div className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
            {stats.open}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            In Progress
          </div>
          <div className="mt-1 text-2xl font-bold text-sky-700 tabular-nums">
            {stats.inProgress}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            Resolved
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.resolved}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            Total Tickets
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {stats.total}
          </div>
        </Card>
      </div>

      {/* Master-Detail */}
      <Card className="overflow-hidden border-border/70">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setStatusFilter(f.value)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium transition",
                  statusFilter === f.value
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as "ALL" | TicketPriority)
              }
              className="h-9 rounded-xl border border-border bg-background px-3 text-xs outline-none"
            >
              <option value="ALL">All priorities</option>
              {(Object.keys(TICKET_PRIORITY_META) as TicketPriority[]).map(
                (p) => (
                  <option key={p} value={p}>
                    {TICKET_PRIORITY_META[p].label}
                  </option>
                ),
              )}
            </select>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search #ticket, school, subject…"
                className="h-9 pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        {tickets.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-surface text-muted-foreground">
              <Ticket className="size-6" />
            </div>
            <h2 className="mt-3 text-base font-semibold">
              No support tickets received yet
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              When an institution submits a support ticket, it will appear here.
            </p>
          </div>
        ) : (
          <div className="grid min-h-[500px] lg:grid-cols-[360px_1fr]">
            {/* Left List */}
            <div className="max-h-[640px] divide-y divide-border/60 overflow-y-auto border-b border-border/60 lg:border-r lg:border-b-0">
              {filteredTickets.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  No tickets match your filter.
                </div>
              ) : (
                filteredTickets.map((ticket) => {
                  const statusMeta = TICKET_STATUS_META[ticket.status];
                  const priorityMeta = TICKET_PRIORITY_META[ticket.priority];
                  const isSelected = selectedTicket?.id === ticket.id;
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setSelectedId(ticket.id)}
                      className={cn(
                        "w-full px-4 py-3.5 text-left transition",
                        isSelected ? "bg-surface" : "hover:bg-surface/50",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                          #{ticket.ticketNumber} ·{" "}
                          {TICKET_CATEGORY_LABEL[ticket.category]}
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                            statusMeta.badgeClass,
                          )}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                      <div className="mt-1 line-clamp-1 text-sm font-semibold text-foreground">
                        {ticket.subject}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {ticket.institutionName} · {ticket.createdByName}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span
                          className={cn(
                            "rounded border px-1.5 py-0.5 text-[10px] font-medium",
                            priorityMeta.badgeClass,
                          )}
                        >
                          {priorityMeta.label}
                        </span>
                        <span>{formatTicketDate(ticket.lastReplyAt)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Right Detail */}
            {selectedTicket ? (
              <div className="flex flex-col">
                <div className="space-y-3 border-b border-border/60 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-semibold tabular-nums">
                          Ticket #{selectedTicket.ticketNumber}
                        </span>
                        <span>·</span>
                        <span>
                          {TICKET_CATEGORY_LABEL[selectedTicket.category]}
                        </span>
                        <span>·</span>
                        <span>
                          {formatTicketDate(selectedTicket.createdAt)}
                        </span>
                      </div>
                      <h2 className="mt-1 text-lg font-bold">
                        {selectedTicket.subject}
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Link
                          href={`/master/institutions/${selectedTicket.institutionId}`}
                          className="inline-flex items-center gap-1 font-semibold text-foreground hover:underline"
                        >
                          <Building2 className="size-3.5" />
                          {selectedTicket.institutionName}
                          <ExternalLink className="size-3" />
                        </Link>
                        <span>·</span>
                        <span>
                          {selectedTicket.createdByName} (
                          {selectedTicket.createdByEmail})
                        </span>
                        {selectedTicket.institutionPhone ? (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">
                              {selectedTicket.institutionPhone}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    {/* Controls */}
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        disabled={busy}
                        value={selectedTicket.status}
                        onChange={(e) =>
                          handleUpdate({
                            status: e.target.value as TicketStatus,
                          })
                        }
                        aria-label="Ticket status"
                        className="h-9 rounded-xl border border-border bg-background px-2.5 text-xs font-semibold outline-none"
                      >
                        {(Object.keys(TICKET_STATUS_META) as TicketStatus[]).map(
                          (s) => (
                            <option key={s} value={s}>
                              {TICKET_STATUS_META[s].label}
                            </option>
                          ),
                        )}
                      </select>

                      <select
                        disabled={busy}
                        value={selectedTicket.priority}
                        onChange={(e) =>
                          handleUpdate({
                            priority: e.target.value as TicketPriority,
                          })
                        }
                        aria-label="Ticket priority"
                        className="h-9 rounded-xl border border-border bg-background px-2.5 text-xs font-semibold outline-none"
                      >
                        {(
                          Object.keys(TICKET_PRIORITY_META) as TicketPriority[]
                        ).map((p) => (
                          <option key={p} value={p}>
                            {TICKET_PRIORITY_META[p].label}
                          </option>
                        ))}
                      </select>

                      {selectedTicket.assignedToId === currentAdminId ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleUpdate({ unassign: true })}
                        >
                          Assigned to you (Unassign)
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleUpdate({ assignToMe: true })}
                          className="gap-1.5"
                        >
                          <UserCheck className="size-3.5" />
                          {selectedTicket.assignedToName
                            ? `Reassign (${selectedTicket.assignedToName})`
                            : "Assign to me"}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Thread */}
                <div className="flex-1 space-y-3 overflow-y-auto p-5 max-h-[380px]">
                  {selectedTicket.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={cn(
                        "rounded-2xl border p-3.5 text-sm",
                        msg.isStaffReply
                          ? "border-emerald-200 bg-emerald-50/60"
                          : "border-border/70 bg-surface/60",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold">
                          {msg.senderName}{" "}
                          {msg.isStaffReply ? (
                            <span className="ml-1 rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white">
                              Staff
                            </span>
                          ) : (
                            <span className="ml-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              Institution
                            </span>
                          )}
                        </span>
                        <span className="text-muted-foreground">
                          {formatTicketDate(msg.createdAt)}
                        </span>
                      </div>
                      <div className="mt-2">
                        <SupportRichBody html={msg.body} />
                        <SupportAttachmentList attachments={msg.attachments} />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Staff Reply Box */}
                <div className="border-t border-border/60 bg-surface/30 p-4">
                  <div className="space-y-3">
                    <RichTextEditor
                      key={`master-reply-${selectedTicket.id}-${replyEditorKey}`}
                      name="master-support-reply"
                      minHeight={100}
                      placeholder="Write a staff reply to the institution…"
                      onChange={setReplyText}
                    />
                    <SupportAttachmentUploader
                      attachments={replyAttachments}
                      onChange={setReplyAttachments}
                      disabled={busy}
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          busy ||
                          (!replyText.replace(/<[^>]+>/g, "").trim() &&
                            replyAttachments.length === 0)
                        }
                        onClick={() => handleReply(true)}
                        className="gap-1.5"
                      >
                        <CheckCircle2 className="size-4" />
                        Send & Mark Resolved
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          busy ||
                          (!replyText.replace(/<[^>]+>/g, "").trim() &&
                            replyAttachments.length === 0)
                        }
                        onClick={() => handleReply(false)}
                        className="gap-1.5"
                      >
                        <Send className="size-4" />
                        Send Reply
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  );
}
