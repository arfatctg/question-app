import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/lib/auth-actions";

export const metadata: Metadata = {
  title: "No institution access",
};

export default async function NoAccessPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex size-14 items-center justify-center rounded-full bg-surface-alt">
        <ShieldAlert className="size-6" />
      </div>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">
          No institution yet
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {session.user.email} is signed in, but this account is not linked to an
          active institution. Ask your institution admin to invite you, or
          contact support.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {session.user.isPlatformAdmin ? (
          <Button asChild className="h-12 w-full">
            <Link href="/master">Open master dashboard</Link>
          </Button>
        ) : null}
        <form action={signOutAction}>
          <Button type="submit" variant="outline" className="h-12 w-full bg-white">
            Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}
