import { Archive, PauseCircle, Pencil, PlayCircle } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDate } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import type { MessageKey } from "@/i18n/translate";
import { db } from "@/lib/db";
import {
  setInstitutionStatus,
  updateInstitution,
} from "@/lib/master-actions";

import {
  INSTITUTION_TYPES,
  INSTITUTION_TYPE_LABEL,
} from "@/lib/institution-types";

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border/60 py-3 last:border-0">
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="text-sm">{value || "—"}</dd>
    </div>
  );
}

export async function ProfileTab({ institutionId }: { institutionId: string }) {
  const t = await getT();
  const locale = await getLocale();
  const institution = await db.institution.findUnique({
    where: { id: institutionId },
    select: {
      id: true,
      name: true,
      nameBn: true,
      type: true,
      brandColor: true,
      email: true,
      phone: true,
      address: true,
      principalName: true,
      website: true,
      logoUrl: true,
      timezone: true,
      status: true,
      createdAt: true,
      trialEndsAt: true,
      subscriptionEndsAt: true,
    },
  });

  if (!institution) return null;

  return (
    <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
      <Card className="gap-2 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-medium">{t("Profile")}</h2>
          <ActionDialog
            trigger={
              <Button variant="outline" size="sm">
                <Pencil />
                {t("Edit")}
              </Button>
            }
            title={t("Edit institution profile")}
            action={updateInstitution}
            submitLabel={t("Save profile")}
            wide
          >
            <input type="hidden" name="institutionId" value={institution.id} />
            <FormGrid>
              <Field label={t("Institution name")} htmlFor="edit-name">
                <Input
                  id="edit-name"
                  name="name"
                  defaultValue={institution.name}
                  required
                />
              </Field>
              <Field label={t("Institution name in Bangla")} htmlFor="edit-name-bn">
                <Input
                  id="edit-name-bn"
                  name="nameBn"
                  defaultValue={institution.nameBn ?? ""}
                  placeholder="বাংলায় প্রতিষ্ঠানের নাম"
                />
              </Field>
              <Field label={t("Type")} htmlFor="edit-type">
                <Select name="type" defaultValue={institution.type}>
                  <SelectTrigger id="edit-type">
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
              <Field label={t("Contact email")} htmlFor="edit-email">
                <Input
                  id="edit-email"
                  name="email"
                  type="email"
                  defaultValue={institution.email ?? ""}
                />
              </Field>
              <Field label={t("Phone")} htmlFor="edit-phone">
                <Input
                  id="edit-phone"
                  name="phone"
                  defaultValue={institution.phone ?? ""}
                />
              </Field>
              <Field label={t("Principal / head")} htmlFor="edit-principal">
                <Input
                  id="edit-principal"
                  name="principalName"
                  defaultValue={institution.principalName ?? ""}
                />
              </Field>
              <Field label={t("Website")} htmlFor="edit-website">
                <Input
                  id="edit-website"
                  name="website"
                  defaultValue={institution.website ?? ""}
                />
              </Field>
              <Field label={t("Address")} htmlFor="edit-address" className="sm:col-span-2">
                <Input
                  id="edit-address"
                  name="address"
                  defaultValue={institution.address ?? ""}
                />
              </Field>
              <Field label={t("Logo URL")} htmlFor="edit-logo" className="sm:col-span-2">
                <Input
                  id="edit-logo"
                  name="logoUrl"
                  defaultValue={institution.logoUrl ?? ""}
                  placeholder="https://…"
                />
              </Field>
              <Field label={t("Timezone")} htmlFor="edit-timezone">
                <Select name="timezone" defaultValue={institution.timezone}>
                  <SelectTrigger id="edit-timezone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Asia/Dhaka">Asia/Dhaka</SelectItem>
                    <SelectItem value="Asia/Kolkata">Asia/Kolkata</SelectItem>
                    <SelectItem value="UTC">UTC</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </FormGrid>
          </ActionDialog>
        </div>

        <dl className="mt-2 grid gap-x-8 sm:grid-cols-2">
          <Detail label={t("Bangla name")} value={institution.nameBn} />
          <Detail
            label={t("Type")}
            value={t.text(INSTITUTION_TYPE_LABEL[institution.type])}
          />
          <Detail label={t("Contact email")} value={institution.email} />
          <Detail label={t("Phone")} value={institution.phone} />
          <Detail label={t("Principal")} value={institution.principalName} />
          <Detail label={t("Website")} value={institution.website} />
          <Detail label={t("Address")} value={institution.address} />
          <Detail label={t("Timezone")} value={institution.timezone} />
          <Detail label={t("Created")} value={formatDate(locale, institution.createdAt)} />
          <Detail
            label={t("Trial ends")}
            value={institution.trialEndsAt ? formatDate(locale, institution.trialEndsAt) : null}
          />
          <Detail
            label={t("Subscription ends")}
            value={
              institution.subscriptionEndsAt
                ? formatDate(locale, institution.subscriptionEndsAt)
                : null
            }
          />
        </dl>
      </Card>

      <Card className="gap-3 p-5">
        <h2 className="text-xl font-medium">{t("Access on the platform")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Suspending blocks sign-in for everyone at this institution without deleting any data. Archiving keeps records but removes the tenant from active lists.")}
        </p>
        <div className="flex flex-col gap-2">
          {institution.status !== "ACTIVE" ? (
            <ActionForm
              action={setInstitutionStatus}
              values={{ institutionId: institution.id, status: "ACTIVE" }}
              variant="brand"
              size="default"
            >
              <PlayCircle />
              {t("Activate institution")}
            </ActionForm>
          ) : null}
          {institution.status !== "SUSPENDED" ? (
            <ActionForm
              action={setInstitutionStatus}
              values={{ institutionId: institution.id, status: "SUSPENDED" }}
              confirm={t("Suspend this institution? Everyone there loses access until you reactivate it.")}
              size="default"
            >
              <PauseCircle />
              {t("Suspend access")}
            </ActionForm>
          ) : null}
          {institution.status !== "ARCHIVED" ? (
            <ActionForm
              action={setInstitutionStatus}
              values={{ institutionId: institution.id, status: "ARCHIVED" }}
              confirm={t("Archive this institution? It disappears from active lists but its records stay.")}
              size="default"
            >
              <Archive />
              {t("Archive institution")}
            </ActionForm>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
