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
import { getLocale, getT } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { db } from "@/lib/db";
import { institutionStatus, subscriptionStatus } from "@/lib/master-labels";
import {
  INSTITUTION_TYPES,
  INSTITUTION_TYPE_LABEL,
  type InstitutionTypeValue,
} from "@/lib/institution-types";
import { createInstitution } from "@/lib/master-actions";
import { SupportSessionButton } from "./support-session-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Institutions") };
}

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
  const t = await getT();
  const locale = await getLocale();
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
        ...(type !== "all" &&
        (INSTITUTION_TYPES as readonly string[]).includes(type)
          ? { type: type as InstitutionTypeValue }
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
        title={t("Institutions")}
        description={t("Schools and coaching centres on the platform. Open a dashboard in support mode to help a tenant.")}
        actions={
          <ActionDialog
            trigger={
              <Button>
                {t("New institution")}
                <Plus />
              </Button>
            }
            title={t("Onboard an institution")}
            description={t("A unique institution ID is generated automatically. You can add staff, subscription and branding on the next screen.")}
            action={createInstitution}
            submitLabel={t("Create institution")}
            wide
          >
            <FormGrid>
              <Field label={t("Institution name")} htmlFor="institution-name">
                <Input
                  id="institution-name"
                  name="name"
                  placeholder={t("e.g. Motijheel Ideal School")}
                  required
                />
              </Field>
              <Field label={t("Institution name in Bangla")} htmlFor="institution-name-bn">
                <Input
                  id="institution-name-bn"
                  name="nameBn"
                  placeholder="বাংলায় প্রতিষ্ঠানের নাম"
                />
              </Field>
              <Field label={t("Type")} htmlFor="institution-type">
                <Select name="type" defaultValue="SCHOOL">
                  <SelectTrigger id="institution-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INSTITUTION_TYPES.map((tVal) => (
                      <SelectItem key={tVal} value={tVal}>
                        {t.text(INSTITUTION_TYPE_LABEL[tVal])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("Contact email")} htmlFor="institution-email">
                <Input
                  id="institution-email"
                  name="email"
                  type="email"
                  placeholder="admin@school.edu.bd"
                />
              </Field>
              <Field label={t("Phone")} htmlFor="institution-phone">
                <Input
                  id="institution-phone"
                  name="phone"
                  placeholder="+8801XXXXXXXXX"
                />
              </Field>
              <Field label={t("Principal / head")} htmlFor="institution-principal">
                <Input
                  id="institution-principal"
                  name="principalName"
                  placeholder={t("Full name")}
                />
              </Field>
              <Field label={t("Brand colour")} htmlFor="institution-brand">
                <Input
                  id="institution-brand"
                  name="brandColor"
                  type="color"
                  defaultValue="#276500"
                  className="h-11 w-full cursor-pointer rounded-full px-2 py-1"
                />
              </Field>
              <Field label={t("Address")} htmlFor="institution-address" className="sm:col-span-2">
                <Input
                  id="institution-address"
                  name="address"
                  placeholder={t("Street, area, district")}
                />
              </Field>
              <Field label={t("Plan")} htmlFor="institution-plan">
                <Select name="planId" defaultValue="none">
                  <SelectTrigger id="institution-plan">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("No plan yet")}</SelectItem>
                    {plans.map((plan) => (
                      <SelectItem key={plan.id} value={plan.id}>
                        {plan.name} · ৳{plan.priceBdt.toLocaleString("en-BD")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label={t("Trial days")}
                htmlFor="institution-trial"
                hint={t("0 starts the plan immediately.")}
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
            ? t("Add a reason of at least 5 characters before opening a dashboard.")
            : t("That institution could not be found. Refresh and try again.")}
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
            placeholder={t("Search by name, code or slug")}
            className="pl-11"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:w-96">
          <Select name="status" defaultValue={status}>
            <SelectTrigger aria-label={t("Filter by status")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All statuses")}</SelectItem>
              <SelectItem value="ACTIVE">{t("Active")}</SelectItem>
              <SelectItem value="SUSPENDED">{t("Suspended")}</SelectItem>
              <SelectItem value="ARCHIVED">{t("Archived")}</SelectItem>
            </SelectContent>
          </Select>
          <Select name="type" defaultValue={type}>
            <SelectTrigger aria-label={t("Filter by type")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All types")}</SelectItem>
              {INSTITUTION_TYPES.map((tVal) => (
                <SelectItem key={tVal} value={tVal}>
                  {t.text(INSTITUTION_TYPE_LABEL[tVal])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" variant="outline">
          {t("Apply")}
        </Button>
      </form>

      {institutions.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={q || status !== "all" || type !== "all" ? t("No matches") : t("No institutions yet")}
          description={t("Onboard a school or coaching centre to create its unique institution ID, trial and subscription.")}
        />
      ) : (
        <div className="overflow-hidden rounded-card bg-card p-2">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Institution")}</TableHead>
                <TableHead>{t("Type")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead>{t("Staff")}</TableHead>
                <TableHead>{t("Subscription")}</TableHead>
                <TableHead className="text-right">{t("Support")}</TableHead>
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
                      {t.text(INSTITUTION_TYPE_LABEL[institution.type])}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadge.variant}>{t(statusBadge.label)}</Badge>
                    </TableCell>
                    <TableCell>{institution.memberships.length}</TableCell>
                    <TableCell>
                      {subscription && planStatus ? (
                        <div className="flex flex-col gap-1">
                          <Badge variant={planStatus.variant}>
                            {t(planStatus.label)}
                          </Badge>
                          <span className="text-xs">
                            {subscription.plan.name} ·{" "}
                            {t("until {date}", {
                              date: formatDate(locale, subscription.currentPeriodEnd),
                            })}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs">{t("No active plan")}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {institution.status === "ACTIVE" ? (
                        <SupportSessionButton
                          institutionId={institution.id}
                          institutionName={institution.name}
                        />
                      ) : (
                        <span className="text-xs">{t("Unavailable")}</span>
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
