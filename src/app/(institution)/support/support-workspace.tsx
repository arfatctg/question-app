"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  Headset,
  Mail,
  MessageSquarePlus,
  Search,
  Send,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";
import {
  FacebookIcon,
  PUBLIC_SOCIAL_LINKS,
  WhatsAppIcon,
  YouTubeIcon,
} from "@/components/public/social-support";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  createSupportTicketAction,
  replySupportTicketAction,
} from "@/lib/support-actions";
import { cn } from "@/lib/utils";

export type InstitutionTicketMessage = {
  id: string;
  body: string;
  isStaffReply: boolean;
  createdAt: string;
  senderName: string;
  attachments: SupportAttachmentItem[];
};

export type InstitutionTicketItem = {
  id: string;
  ticketNumber: number;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  lastReplyAt: string;
  createdAt: string;
  createdByName: string;
  assignedToName: string | null;
  messages: InstitutionTicketMessage[];
};

const STATUS_FILTERS: Array<{ value: "ALL" | TicketStatus; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In Progress" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "CLOSED", label: "Closed" },
];

export function SupportWorkspace({
  tickets,
  supportEmail,
  institutionName,
}: {
  tickets: InstitutionTicketItem[];
  supportEmail: string | null;
  institutionName: string;
}) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | TicketStatus>(
    "ALL",
  );
  const [search, setSearch] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(
    tickets[0]?.id ?? null,
  );

  // New ticket modal
  const [newOpen, setNewOpen] = React.useState(false);
  const [subject, setSubject] = React.useState("");
  const [category, setCategory] = React.useState<TicketCategory>("GENERAL");
  const [priority, setPriority] = React.useState<TicketPriority>("MEDIUM");
  const [message, setMessage] = React.useState("");
  const [newAttachments, setNewAttachments] = React.useState<
    SupportAttachmentItem[]
  >([]);
  const [newEditorKey, setNewEditorKey] = React.useState(0);
  const [creating, setCreating] = React.useState(false);

  // Reply box
  const [replyText, setReplyText] = React.useState("");
  const [replyAttachments, setReplyAttachments] = React.useState<
    SupportAttachmentItem[]
  >([]);
  const [replyEditorKey, setReplyEditorKey] = React.useState(0);
  const [replying, setReplying] = React.useState(false);

  const filteredTickets = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (statusFilter !== "ALL" && ticket.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ticket.subject.toLowerCase().includes(q) ||
        `#${ticket.ticketNumber}`.includes(q) ||
        TICKET_CATEGORY_LABEL[ticket.category].toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, search]);

  const selectedTicket = React.useMemo(
    () =>
      filteredTickets.find((t) => t.id === selectedId) ??
      tickets.find((t) => t.id === selectedId) ??
      filteredTickets[0] ??
      null,
    [filteredTickets, tickets, selectedId],
  );

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const res = await createSupportTicketAction({
        subject,
        category,
        priority,
        message,
        attachments: newAttachments,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Support ticket submitted.");
      setNewOpen(false);
      setSubject("");
      setCategory("GENERAL");
      setPriority("MEDIUM");
      setMessage("");
      setNewAttachments([]);
      setNewEditorKey((k) => k + 1);
      setSelectedId(res.ticketId);
      router.refresh();
    } finally {
      setCreating(false);
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTicket || replying) return;
    setReplying(true);
    try {
      const res = await replySupportTicketAction({
        ticketId: selectedTicket.id,
        message: replyText,
        attachments: replyAttachments,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Reply sent.");
      setReplyText("");
      setReplyAttachments([]);
      setReplyEditorKey((k) => k + 1);
      router.refresh();
    } finally {
      setReplying(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Support & Help Centre
          </h1>
          <p className="text-sm text-muted-foreground">
            Reach us on WhatsApp, watch video tutorials, or submit a support
            ticket for {institutionName}.
          </p>
        </div>
        <Button onClick={() => setNewOpen(true)} className="gap-2">
          <MessageSquarePlus className="size-4" />
          New Support Ticket
        </Button>
      </div>

      {/* Direct Support & Social Channels */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <a
          href={PUBLIC_SOCIAL_LINKS.whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="group rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 transition hover:border-emerald-300 hover:bg-emerald-50"
        >
          <div className="flex items-center justify-between">
            <div className="flex size-10 items-center justify-center rounded-xl bg-[#25D366] text-white shadow-xs">
              <WhatsAppIcon className="size-5" />
            </div>
            <ExternalLink className="size-4 text-emerald-700/60 transition group-hover:text-emerald-800" />
          </div>
          <div className="mt-3 text-sm font-semibold text-emerald-950">
            WhatsApp Support
          </div>
          <div className="mt-0.5 text-xs font-medium text-emerald-800 tabular-nums">
            {PUBLIC_SOCIAL_LINKS.whatsappDisplay}
          </div>
          <div className="mt-1 text-[11px] text-emerald-700/80">
            Fast chat support for urgent help
          </div>
        </a>

        <a
          href={PUBLIC_SOCIAL_LINKS.youtube}
          target="_blank"
          rel="noopener noreferrer"
          className="group rounded-2xl border border-border/70 bg-card p-4 transition hover:border-red-200 hover:bg-red-50/30"
        >
          <div className="flex items-center justify-between">
            <div className="flex size-10 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <YouTubeIcon className="size-5" />
            </div>
            <ExternalLink className="size-4 text-muted-foreground transition group-hover:text-red-600" />
          </div>
          <div className="mt-3 text-sm font-semibold">YouTube Tutorials</div>
          <div className="mt-0.5 text-xs text-muted-foreground">@EdunExam</div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            Step-by-step video guides
          </div>
        </a>

        <a
          href={PUBLIC_SOCIAL_LINKS.facebook}
          target="_blank"
          rel="noopener noreferrer"
          className="group rounded-2xl border border-border/70 bg-card p-4 transition hover:border-sky-200 hover:bg-sky-50/30"
        >
          <div className="flex items-center justify-between">
            <div className="flex size-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <FacebookIcon className="size-5" />
            </div>
            <ExternalLink className="size-4 text-muted-foreground transition group-hover:text-sky-600" />
          </div>
          <div className="mt-3 text-sm font-semibold">Facebook Page</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            EDUnEXAM Community
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            Updates, tips & announcements
          </div>
        </a>

        <div className="rounded-2xl border border-border/70 bg-card p-4">
          <div className="flex items-center justify-between">
            <div className="flex size-10 items-center justify-center rounded-xl bg-surface text-foreground">
              {supportEmail ? (
                <Mail className="size-5" />
              ) : (
                <Headset className="size-5" />
              )}
            </div>
          </div>
          <div className="mt-3 text-sm font-semibold">Ticket Desk</div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {supportEmail ?? "Tracked inside your dashboard"}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {tickets.length} total ticket{tickets.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {/* Tickets Master-Detail */}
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

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tickets or #number…"
              className="h-9 pl-8 text-xs"
            />
          </div>
        </div>

        {tickets.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-surface text-muted-foreground">
              <Ticket className="size-6" />
            </div>
            <h2 className="mt-3 text-base font-semibold">
              No support tickets yet
            </h2>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              Have a question about billing, paper building, or your question
              bank? Open a ticket and our team will reply right here.
            </p>
            <Button onClick={() => setNewOpen(true)} className="mt-4 gap-2">
              <MessageSquarePlus className="size-4" />
              Create your first ticket
            </Button>
          </div>
        ) : (
          <div className="grid min-h-[440px] lg:grid-cols-[340px_1fr]">
            {/* Left List */}
            <div className="max-h-[580px] divide-y divide-border/60 overflow-y-auto border-b border-border/60 lg:border-r lg:border-b-0">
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
                <div className="border-b border-border/60 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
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
                          Created by {selectedTicket.createdByName} on{" "}
                          {formatTicketDate(selectedTicket.createdAt)}
                        </span>
                      </div>
                      <h2 className="mt-1 text-lg font-bold">
                        {selectedTicket.subject}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                          TICKET_PRIORITY_META[selectedTicket.priority]
                            .badgeClass,
                        )}
                      >
                        {TICKET_PRIORITY_META[selectedTicket.priority].label}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                          TICKET_STATUS_META[selectedTicket.status].badgeClass,
                        )}
                      >
                        {TICKET_STATUS_META[selectedTicket.status].label}
                      </span>
                    </div>
                  </div>
                </div>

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
                              Support Team
                            </span>
                          ) : null}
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

                <form
                  onSubmit={handleSendReply}
                  className="border-t border-border/60 bg-surface/30 p-4"
                >
                  <div className="space-y-3">
                    <RichTextEditor
                      key={`reply-${selectedTicket.id}-${replyEditorKey}`}
                      name="support-reply"
                      minHeight={100}
                      placeholder={
                        selectedTicket.status === "RESOLVED" ||
                        selectedTicket.status === "CLOSED"
                          ? "Write a follow-up message to reopen this ticket…"
                          : "Write a reply…"
                      }
                      onChange={setReplyText}
                    />
                    <SupportAttachmentUploader
                      attachments={replyAttachments}
                      onChange={setReplyAttachments}
                      disabled={replying}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {selectedTicket.assignedToName
                          ? `Assigned to ${selectedTicket.assignedToName}`
                          : "Waiting for support assignment"}
                      </span>
                      <Button
                        type="submit"
                        disabled={
                          replying ||
                          (!replyText.replace(/<[^>]+>/g, "").trim() &&
                            replyAttachments.length === 0)
                        }
                        className="gap-2"
                      >
                        <Send className="size-4" />
                        {replying ? "Sending…" : "Send Reply"}
                      </Button>
                    </div>
                  </div>
                </form>
              </div>
            ) : null}
          </div>
        )}
      </Card>

      {/* New Ticket Dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>New Support Ticket</DialogTitle>
            <DialogDescription>
              Describe your issue or request. Our support team will respond
              here.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTicket} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Subject</label>
              <Input
                required
                minLength={3}
                maxLength={160}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Need help with Class 8 question import"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Category</label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as TicketCategory)
                  }
                  className="flex h-10 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring/30"
                >
                  {(
                    Object.keys(TICKET_CATEGORY_LABEL) as TicketCategory[]
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {TICKET_CATEGORY_LABEL[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Priority</label>
                <select
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as TicketPriority)
                  }
                  className="flex h-10 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring/30"
                >
                  {(
                    Object.keys(TICKET_PRIORITY_META) as TicketPriority[]
                  ).map((p) => (
                    <option key={p} value={p}>
                      {TICKET_PRIORITY_META[p].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Message</label>
              <RichTextEditor
                key={`new-ticket-${newEditorKey}`}
                name="support-new-message"
                minHeight={140}
                placeholder="Please share as many details as possible…"
                onChange={setMessage}
              />
            </div>

            <SupportAttachmentUploader
              attachments={newAttachments}
              onChange={setNewAttachments}
              disabled={creating}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? "Submitting…" : "Submit Ticket"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
