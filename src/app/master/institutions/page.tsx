import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Plus, Search } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db } from "@/lib/db";
import { createInstitution } from "@/lib/master-actions";
import { SupportSessionButton } from "./support-session-button";

export const metadata: Metadata = {
  title: "Institutions",
};

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const institutionStatus = {
  ACTIVE: { label: "Active", variant: "success" as const },
  SUSPENDED: { label: "Suspended", variant: "warning" as const },
  ARCHIVED: { label: "Archived", variant: "muted" as const },
};

const subscriptionStatus = {
  TRIAL: { label: "Trial", variant: "warning" as const },
  ACTIVE: { label: "Paid", variant: "success" as const },
  PAST_DUE: { label: "Past due", variant: "danger" as const },
  EXPIRED: { label: "Expired", variant: "muted" as const },
  CANCELLED: { label: "Cancelled", variant: "muted" as const },
};

type InstitutionsSearch = {
  q?: string;
  status?: string;
  type?: string;
  error?: string;
};

export default async function InstitutionsPage({
  searchParams,
}: {
  searchParams: Promise<InstitutionsSearch>;
}) {
  const { q = "", status = "all", type = "all", error } = await searchParams;

  const [institutions, plans] = await Promise.all([
    db.institution.findMany({
      where: {
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
                { slug: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(status !== "all"
          ? { status: status as "ACTIVE" | "SUSPENDED" | "ARCHIVED" }
          : {}),
        ...(type !== "all"
          ? { type: type as "SCHOOL" | "COACHING_CENTER" }
          : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        code: true,
        type: true,
        status: true,
        brandColor: true,
        memberships: {
          where: { status: "ACTIVE" },
          select: { id: true },
        },
        subscriptions: {
          where: { status: { in: ["TRIAL", "ACTIVE", "PAST_DUE"] } },
          orderBy: { currentPeriodEnd: "desc" },
          take: 1,
          select: {
            status: true,
            currentPeriodEnd: true,
            plan: { select: { name: true } },
          },
        },
      },
    }),
    db.plan.findMany({
      where: { isActive: true },
      orderBy: { priceBdt: "asc" },
      select: { id: true, name: true, trialDays: true, priceBdt: true },
    }),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Institutions"
        description="Schools and coaching centres on the platform. Open a dashboard in support mode to help a tenant."
        actions={
          <ActionDialog
            trigger={
              <Button>
                New institution
                <Plus />
              </Button>
            }
            title="Onboard an institution"
            description="A unique institution ID is generated automatically. You can add staff, subscription and branding on the next screen."
            action={createInstitution}
            submitLabel="Create institution"
            wide
          >
            <FormGrid>
              <Field label="Institution name" htmlFor="institution-name">
                <Input
                  id="institution-name"
                  name="name"
                  placeholder="e.g. Motijheel Ideal School"
                  required
                />
              </Field>
              <Field label="Institution name in Bangla" htmlFor="institution-name-bn">
                <Input
                  id="institution-name-bn"
                  name="nameBn"
                  placeholder="বাংলায় প্রতিষ্ঠানের নাম"
                />
              </Field>
              <Field label="Type" htmlFor="institution-type">
                <Select name="type" defaultValue="SCHOOL">
                  <SelectTrigger id="institution-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SCHOOL">School</SelectItem>
                    <SelectItem value="COACHING_CENTER">Coaching centre</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Contact email" htmlFor="institution-email">
                <Input
                  id="institution-email"
                  name="email"
                  type="email"
                  placeholder="admin@school.edu.bd"
                />
              </Field>
              <Field label="Phone" htmlFor="institution-phone">
                <Input
                  id="institution-phone"
                  name="phone"
                  placeholder="+8801XXXXXXXXX"
                />
              </Field>
              <Field label="Principal / head" htmlFor="institution-principal">
                <Input
                  id="institution-principal"
                  name="principalName"
                  placeholder="Full name"
                />
              </Field>
              <Field label="Brand colour" htmlFor="institution-brand">
                <Input
                  id="institution-brand"
                  name="brandColor"
                  type="color"
                  defaultValue="#276500"
                  className="h-11 w-full cursor-pointer rounded-full px-2 py-1"
                />
              </Field>
              <Field label="Address" htmlFor="institution-address" className="sm:col-span-2">
                <Input
                  id="institution-address"
                  name="address"
                  placeholder="Street, area, district"
                />
              </Field>
              <Field label="Plan" htmlFor="institution-plan">
                <Select name="planId" defaultValue="none">
                  <SelectTrigger id="institution-plan">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No plan yet</SelectItem>
                    {plans.map((plan) => (
                      <SelectItem key={plan.id} value={plan.id}>
                        {plan.name} · ৳{plan.priceBdt.toLocaleString("en-BD")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Trial days"
                htmlFor="institution-trial"
                hint="0 starts the plan immediately."
              >
                <Input
                  id="institution-trial"
                  name="trialDays"
                  type="number"
                  min={0}
                  max={365}
                  defaultValue={14}
                />
              </Field>
            </FormGrid>
          </ActionDialog>
        }
      />

      {error ? (
        <p
          role="alert"
          className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error === "reason"
            ? "Add a reason of at least 5 characters before opening a dashboard."
            : "That institution could not be found. Refresh and try again."}
        </p>
      ) : null}

      <form
        method="get"
        className="flex flex-col gap-3 rounded-card bg-card p-3 sm:flex-row sm:items-center"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            name="q"
            defaultValue={q}
            placeholder="Search by name, code or slug"
            className="pl-11"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:w-96">
          <Select name="status" defaultValue={status}>
            <SelectTrigger aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="SUSPENDED">Suspended</SelectItem>
              <SelectItem value="ARCHIVED">Archived</SelectItem>
            </SelectContent>
          </Select>
          <Select name="type" defaultValue={type}>
            <SelectTrigger aria-label="Filter by type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="SCHOOL">School</SelectItem>
              <SelectItem value="COACHING_CENTER">Coaching</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      {institutions.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={q || status !== "all" || type !== "all" ? "No matches" : "No institutions yet"}
          description="Onboard a school or coaching centre to create its unique institution ID, trial and subscription."
        />
      ) : (
        <div className="overflow-hidden rounded-card bg-card p-2">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Institution</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Staff</TableHead>
                <TableHead>Subscription</TableHead>
                <TableHead className="text-right">Support</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {institutions.map((institution) => {
                const statusBadge = institutionStatus[institution.status];
                const subscription = institution.subscriptions[0];
                const planStatus = subscription
                  ? subscriptionStatus[subscription.status]
                  : null;
                return (
                  <TableRow key={institution.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: institution.brandColor }}
                        />
                        <div className="min-w-0">
                          <Link
                            href={`/master/institutions/${institution.id}`}
                            className="block truncate font-medium text-foreground hover:underline"
                          >
                            {institution.name}
                          </Link>
                          <p className="text-xs tracking-wide text-muted-foreground uppercase">
                            {institution.code}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {institution.type === "SCHOOL" ? "School" : "Coaching"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                    </TableCell>
                    <TableCell>{institution.memberships.length}</TableCell>
                    <TableCell>
                      {subscription && planStatus ? (
                        <div className="flex flex-col gap-1">
                          <Badge variant={planStatus.variant}>
                            {planStatus.label}
                          </Badge>
                          <span className="text-xs">
                            {subscription.plan.name} · until{" "}
                            {dateFormatter.format(subscription.currentPeriodEnd)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs">No active plan</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {institution.status === "ACTIVE" ? (
                        <SupportSessionButton
                          institutionId={institution.id}
                          institutionName={institution.name}
                        />
                      ) : (
                        <span className="text-xs">Unavailable</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
