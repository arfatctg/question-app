import type { Metadata } from "next";
import { Pencil } from "lucide-react";
import { BrandingCard } from "@/components/institution/branding-card";
import { ClassRangePicker } from "@/components/institution/class-range-picker";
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
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { updateInstitutionProfile } from "@/lib/institution-actions";
import {
  INSTITUTION_TYPES,
  INSTITUTION_TYPE_LABEL,
  formatClassRangeSummary,
  readEnabledClassLevels,
} from "@/lib/institution-types";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireTenant } from "@/lib/tenant";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Institute") };
}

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
  const [t, locale] = await Promise.all([getT(), getLocale()]);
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
      settings: true,
      status: true,
      createdAt: true,
    },
  });

  if (!institution) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={t("Institute")} />
        <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t(
            "This institution could not be loaded. Refresh the page or contact support.",
          )}
        </p>
      </div>
    );
  }

  const enabledLevels = readEnabledClassLevels(institution.settings);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Institute")}
        description={t(
          "Your institution profile, logo, brand colour and printed paper header.",
        )}
      />

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card className="gap-2 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-medium">{t("Profile")}</h2>
            {canManage ? (
              <ActionDialog
                trigger={
                  <Button variant="outline" size="sm">
                    <Pencil />
                    {t("Edit")}
                  </Button>
                }
                title={t("Edit institution profile")}
                description={t(
                  "These details appear on dashboards and printed papers.",
                )}
                action={updateInstitutionProfile}
                submitLabel={t("Save profile")}
                wide
              >
                <FormGrid>
                  <Field label={t("Institution name")} htmlFor="profile-name">
                    <Input
                      id="profile-name"
                      name="name"
                      defaultValue={institution.name}
                      required
                      maxLength={120}
                    />
                  </Field>
                  <Field
                    label={t("Institution name in Bangla")}
                    htmlFor="profile-name-bn"
                  >
                    <Input
                      id="profile-name-bn"
                      name="nameBn"
                      defaultValue={institution.nameBn ?? ""}
                      placeholder={t("Institution name in Bangla")}
                      maxLength={120}
                    />
                  </Field>
                  <Field label={t("Type")} htmlFor="profile-type">
                    <Select name="type" defaultValue={institution.type}>
                      <SelectTrigger id="profile-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {INSTITUTION_TYPES.map((type) => (
                          <SelectItem key={type} value={type}>
                            {t.text(INSTITUTION_TYPE_LABEL[type])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t("Contact email")} htmlFor="profile-email">
                    <Input
                      id="profile-email"
                      name="email"
                      type="email"
                      defaultValue={institution.email ?? ""}
                      maxLength={160}
                    />
                  </Field>
                  <Field label={t("Phone")} htmlFor="profile-phone">
                    <Input
                      id="profile-phone"
                      name="phone"
                      defaultValue={institution.phone ?? ""}
                      maxLength={30}
                    />
                  </Field>
                  <Field
                    label={t("Principal / head")}
                    htmlFor="profile-principal"
                  >
                    <Input
                      id="profile-principal"
                      name="principalName"
                      defaultValue={institution.principalName ?? ""}
                      maxLength={120}
                    />
                  </Field>
                  <Field label={t("Website")} htmlFor="profile-website">
                    <Input
                      id="profile-website"
                      name="website"
                      defaultValue={institution.website ?? ""}
                      placeholder={t("https://…")}
                      maxLength={200}
                    />
                  </Field>
                  <Field
                    label={t("Address")}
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
                  <Field label={t("Timezone")} htmlFor="profile-timezone">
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
                  <Field
                    label={t("Classes taught")}
                    className="sm:col-span-2"
                  >
                    <ClassRangePicker
                      name="enabledClassLevels"
                      defaultValue={enabledLevels}
                    />
                  </Field>
                </FormGrid>
              </ActionDialog>
            ) : null}
          </div>

          <dl className="mt-2 grid gap-x-8 sm:grid-cols-2">
            <Detail label={t("Bangla name")} value={institution.nameBn} />
            <Detail
              label={t("Type")}
              value={t.text(INSTITUTION_TYPE_LABEL[institution.type])}
            />
            <Detail
              label={t("Classes taught")}
              value={formatClassRangeSummary(enabledLevels, locale === "bn")}
            />
            <Detail label={t("Contact email")} value={institution.email} />
            <Detail label={t("Phone")} value={institution.phone} />
            <Detail label={t("Principal")} value={institution.principalName} />
            <Detail label={t("Website")} value={institution.website} />
            <Detail label={t("Address")} value={institution.address} />
            <Detail label={t("Timezone")} value={institution.timezone} />
          </dl>

          {!canManage ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("Ask an institution admin if these details need to change.")}
            </p>
          ) : null}
        </Card>

        <Card className="gap-3 p-5">
          <h2 className="text-xl font-medium">{t("Institution details")}</h2>
          <dl>
            <Detail label={t("Institution name")} value={institution.name} />
            <Detail
              label={t("Institution ID")}
              value={
                <span className="font-mono tracking-wide">
                  {institution.code}
                </span>
              }
            />
            <Detail
              label={t("Status")}
              value={
                <Badge
                  variant={
                    institution.status === "ACTIVE" ? "success" : "warning"
                  }
                >
                  {institution.status === "ACTIVE"
                    ? t("Active")
                    : institution.status === "SUSPENDED"
                      ? t("Suspended")
                      : t("Archived")}
                </Badge>
              }
            />
            <Detail
              label={t("Created")}
              value={formatDate(locale, institution.createdAt)}
            />
          </dl>
          <p className="text-xs text-muted-foreground">
            {t(
              "Your institution ID identifies this workspace in support requests. Status changes are handled by platform staff.",
            )}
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
