import type { Metadata } from "next";
import { Pencil } from "lucide-react";
import { BrandingCard } from "@/components/institution/branding-card";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { db } from "@/lib/db";
import { updateInstitutionProfile } from "@/lib/institution-actions";
import { PERMISSIONS } from "@/lib/permissions";
import { formatDate } from "@/lib/subscription-status";
import { can, requireTenant } from "@/lib/tenant";

export const metadata: Metadata = {
  title: "Institute",
};

const TYPE_LABEL = {
  SCHOOL: "School",
  COACHING_CENTER: "Coaching centre",
} as const;

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border/60 py-3 last:border-0">
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="text-sm break-words">{value || "—"}</dd>
    </div>
  );
}

export default async function InstitutePage() {
  const tenant = await requireTenant();
  const canManage = can(tenant, PERMISSIONS.settingsManage);

  const institution = await db.institution.findFirst({
    where: { id: tenant.institution.id, deletedAt: null },
    select: {
      id: true,
      name: true,
      nameBn: true,
      code: true,
      type: true,
      brandColor: true,
      logoUrl: true,
      email: true,
      phone: true,
      address: true,
      principalName: true,
      website: true,
      timezone: true,
      locale: true,
      status: true,
      createdAt: true,
    },
  });

  if (!institution) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Institute" />
        <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          This institution could not be loaded. Refresh the page or contact
          support.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Institute"
        description="Your institution profile, logo, brand colour and printed paper header."
      />

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card className="gap-2 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-medium">Profile</h2>
            {canManage ? (
              <ActionDialog
                trigger={
                  <Button variant="outline" size="sm">
                    <Pencil />
                    Edit
                  </Button>
                }
                title="Edit institution profile"
                description="These details appear on dashboards and printed papers."
                action={updateInstitutionProfile}
                submitLabel="Save profile"
                wide
              >
                <FormGrid>
                  <Field label="Institution name" htmlFor="profile-name">
                    <Input
                      id="profile-name"
                      name="name"
                      defaultValue={institution.name}
                      required
                      maxLength={120}
                    />
                  </Field>
                  <Field
                    label="Institution name in Bangla"
                    htmlFor="profile-name-bn"
                  >
                    <Input
                      id="profile-name-bn"
                      name="nameBn"
                      defaultValue={institution.nameBn ?? ""}
                      placeholder="বাংলায় প্রতিষ্ঠানের নাম"
                      maxLength={120}
                    />
                  </Field>
                  <Field label="Type" htmlFor="profile-type">
                    <Select name="type" defaultValue={institution.type}>
                      <SelectTrigger id="profile-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="SCHOOL">School</SelectItem>
                        <SelectItem value="COACHING_CENTER">
                          Coaching centre
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Contact email" htmlFor="profile-email">
                    <Input
                      id="profile-email"
                      name="email"
                      type="email"
                      defaultValue={institution.email ?? ""}
                      maxLength={160}
                    />
                  </Field>
                  <Field label="Phone" htmlFor="profile-phone">
                    <Input
                      id="profile-phone"
                      name="phone"
                      defaultValue={institution.phone ?? ""}
                      maxLength={30}
                    />
                  </Field>
                  <Field label="Principal / head" htmlFor="profile-principal">
                    <Input
                      id="profile-principal"
                      name="principalName"
                      defaultValue={institution.principalName ?? ""}
                      maxLength={120}
                    />
                  </Field>
                  <Field label="Website" htmlFor="profile-website">
                    <Input
                      id="profile-website"
                      name="website"
                      defaultValue={institution.website ?? ""}
                      placeholder="https://…"
                      maxLength={200}
                    />
                  </Field>
                  <Field
                    label="Address"
                    htmlFor="profile-address"
                    className="sm:col-span-2"
                  >
                    <Input
                      id="profile-address"
                      name="address"
                      defaultValue={institution.address ?? ""}
                      maxLength={300}
                    />
                  </Field>
                  <Field label="Timezone" htmlFor="profile-timezone">
                    <Select name="timezone" defaultValue={institution.timezone}>
                      <SelectTrigger id="profile-timezone">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Asia/Dhaka">Asia/Dhaka</SelectItem>
                        <SelectItem value="Asia/Kolkata">Asia/Kolkata</SelectItem>
                        <SelectItem value="UTC">UTC</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Interface language" htmlFor="profile-locale">
                    <Select name="locale" defaultValue={institution.locale}>
                      <SelectTrigger id="profile-locale">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="bn">বাংলা (Bangla)</SelectItem>
                        <SelectItem value="en">English</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </FormGrid>
              </ActionDialog>
            ) : null}
          </div>

          <dl className="mt-2 grid gap-x-8 sm:grid-cols-2">
            <Detail label="Bangla name" value={institution.nameBn} />
            <Detail label="Type" value={TYPE_LABEL[institution.type]} />
            <Detail label="Contact email" value={institution.email} />
            <Detail label="Phone" value={institution.phone} />
            <Detail label="Principal" value={institution.principalName} />
            <Detail label="Website" value={institution.website} />
            <Detail label="Address" value={institution.address} />
            <Detail label="Timezone" value={institution.timezone} />
            <Detail
              label="Interface language"
              value={institution.locale === "bn" ? "বাংলা" : "English"}
            />
          </dl>

          {!canManage ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Ask an institution admin if these details need to change.
            </p>
          ) : null}
        </Card>

        <Card className="gap-3 p-5">
          <h2 className="text-xl font-medium">Institution details</h2>
          <dl>
            <Detail label="Institution name" value={institution.name} />
            <Detail
              label="Institution ID"
              value={
                <span className="font-mono tracking-wide">
                  {institution.code}
                </span>
              }
            />
            <Detail
              label="Status"
              value={
                <Badge
                  variant={
                    institution.status === "ACTIVE" ? "success" : "warning"
                  }
                >
                  {institution.status === "ACTIVE"
                    ? "Active"
                    : institution.status === "SUSPENDED"
                      ? "Suspended"
                      : "Archived"}
                </Badge>
              }
            />
            <Detail label="Created" value={formatDate(institution.createdAt)} />
          </dl>
          <p className="text-xs text-muted-foreground">
            Your institution ID identifies this workspace in support requests.
            Status changes are handled by platform staff.
          </p>
        </Card>
      </div>

      <BrandingCard
        institutionName={institution.name}
        brandColor={institution.brandColor}
        logoUrl={institution.logoUrl}
        canManage={canManage}
      />
    </div>
  );
}
