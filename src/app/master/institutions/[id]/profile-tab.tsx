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
import { db } from "@/lib/db";
import { dateFormat } from "@/lib/master-labels";
import {
  setInstitutionStatus,
  updateInstitution,
} from "@/lib/master-actions";

const typeLabel = {
  SCHOOL: "School",
  COACHING_CENTER: "Coaching centre",
};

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
      locale: true,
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
          <h2 className="text-xl font-medium">Profile</h2>
          <ActionDialog
            trigger={
              <Button variant="outline" size="sm">
                <Pencil />
                Edit
              </Button>
            }
            title="Edit institution profile"
            action={updateInstitution}
            submitLabel="Save profile"
            wide
          >
            <input type="hidden" name="institutionId" value={institution.id} />
            <FormGrid>
              <Field label="Institution name" htmlFor="edit-name">
                <Input
                  id="edit-name"
                  name="name"
                  defaultValue={institution.name}
                  required
                />
              </Field>
              <Field label="Institution name in Bangla" htmlFor="edit-name-bn">
                <Input
                  id="edit-name-bn"
                  name="nameBn"
                  defaultValue={institution.nameBn ?? ""}
                  placeholder="বাংলায় প্রতিষ্ঠানের নাম"
                />
              </Field>
              <Field label="Type" htmlFor="edit-type">
                <Select name="type" defaultValue={institution.type}>
                  <SelectTrigger id="edit-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SCHOOL">School</SelectItem>
                    <SelectItem value="COACHING_CENTER">Coaching centre</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Contact email" htmlFor="edit-email">
                <Input
                  id="edit-email"
                  name="email"
                  type="email"
                  defaultValue={institution.email ?? ""}
                />
              </Field>
              <Field label="Phone" htmlFor="edit-phone">
                <Input
                  id="edit-phone"
                  name="phone"
                  defaultValue={institution.phone ?? ""}
                />
              </Field>
              <Field label="Principal / head" htmlFor="edit-principal">
                <Input
                  id="edit-principal"
                  name="principalName"
                  defaultValue={institution.principalName ?? ""}
                />
              </Field>
              <Field label="Website" htmlFor="edit-website">
                <Input
                  id="edit-website"
                  name="website"
                  defaultValue={institution.website ?? ""}
                />
              </Field>
              <Field label="Address" htmlFor="edit-address" className="sm:col-span-2">
                <Input
                  id="edit-address"
                  name="address"
                  defaultValue={institution.address ?? ""}
                />
              </Field>
              <Field label="Logo URL" htmlFor="edit-logo" className="sm:col-span-2">
                <Input
                  id="edit-logo"
                  name="logoUrl"
                  defaultValue={institution.logoUrl ?? ""}
                  placeholder="https://…"
                />
              </Field>
              <Field label="Timezone" htmlFor="edit-timezone">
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
              <Field label="Interface language" htmlFor="edit-locale">
                <Select name="locale" defaultValue={institution.locale}>
                  <SelectTrigger id="edit-locale">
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
        </div>

        <dl className="mt-2 grid gap-x-8 sm:grid-cols-2">
          <Detail label="Bangla name" value={institution.nameBn} />
          <Detail label="Type" value={typeLabel[institution.type]} />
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
          <Detail label="Created" value={dateFormat.format(institution.createdAt)} />
          <Detail
            label="Trial ends"
            value={institution.trialEndsAt ? dateFormat.format(institution.trialEndsAt) : null}
          />
          <Detail
            label="Subscription ends"
            value={
              institution.subscriptionEndsAt
                ? dateFormat.format(institution.subscriptionEndsAt)
                : null
            }
          />
        </dl>
      </Card>

      <Card className="gap-3 p-5">
        <h2 className="text-xl font-medium">Access on the platform</h2>
        <p className="text-sm text-muted-foreground">
          Suspending blocks sign-in for everyone at this institution without deleting
          any data. Archiving keeps records but removes the tenant from active lists.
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
              Activate institution
            </ActionForm>
          ) : null}
          {institution.status !== "SUSPENDED" ? (
            <ActionForm
              action={setInstitutionStatus}
              values={{ institutionId: institution.id, status: "SUSPENDED" }}
              confirm="Suspend this institution? Everyone there loses access until you reactivate it."
              size="default"
            >
              <PauseCircle />
              Suspend access
            </ActionForm>
          ) : null}
          {institution.status !== "ARCHIVED" ? (
            <ActionForm
              action={setInstitutionStatus}
              values={{ institutionId: institution.id, status: "ARCHIVED" }}
              confirm="Archive this institution? It disappears from active lists but its records stay."
              size="default"
            >
              <Archive />
              Archive institution
            </ActionForm>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
