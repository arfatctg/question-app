import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { hashOpaqueToken } from "@/lib/tokens";
import { AcceptInviteForm } from "./accept-invite-form";

export const metadata: Metadata = {
  title: "Accept invitation",
};

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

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
          Invitation unavailable
        </h1>
        <p className="text-sm text-muted-foreground">
          This invitation link is invalid, already used or has expired. Ask your
          institution admin to send a new one.
        </p>
        <Link
          href="/login"
          className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
        >
          Go to sign in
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
          Invitation
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Join {invite.institution.name}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {invite.role?.name
            ? `You have been invited as ${invite.role.name}.`
            : "You have been invited to join this institution."}{" "}
          The invitation was sent to{" "}
          <span className="font-medium text-foreground">{invite.email}</span>.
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
