import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { hashOpaqueToken } from "@/lib/tokens";
import { AcceptInviteForm } from "./accept-invite-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Accept invitation") };
}

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ token }, t] = await Promise.all([searchParams, getT()]);

  const invite = token
    ? await db.invitation.findUnique({
        where: { token: hashOpaqueToken(token) },
        include: {
          institution: { select: { name: true, status: true } },
          role: { select: { name: true } },
        },
      })
    : null;

  if (
    !token ||
    !invite ||
    invite.acceptedAt ||
    invite.expiresAt < new Date() ||
    invite.institution.status !== "ACTIVE"
  ) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t("Invitation unavailable")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(
            "This invitation link is invalid, already used or has expired. Ask your institution admin to send a new one.",
          )}
        </p>
        <Link
          href="/login"
          className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
        >
          {t("Go to sign in")}
        </Link>
      </div>
    );
  }

  const session = await auth();
  const signedInEmail = session?.user?.email?.toLowerCase() ?? null;
  const accountExists = Boolean(
    await db.user.findUnique({
      where: { email: invite.email },
      select: { id: true },
    }),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {t("Invitation")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          {t("Join {institution}", { institution: invite.institution.name })}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {invite.role?.name
            ? t("You have been invited as {role}.", { role: invite.role.name })
            : t("You have been invited to join this institution.")}{" "}
          {t("The invitation was sent to {email}.", { email: invite.email })}
        </p>
      </div>

      <AcceptInviteForm
        token={token}
        email={invite.email}
        defaultName={session?.user?.name ?? ""}
        signedInEmail={signedInEmail}
        needsAccount={!accountExists}
      />
    </div>
  );
}
