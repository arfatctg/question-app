import { MasterShell } from "@/components/app-shell/master-shell";
import { requireMasterAccess } from "@/lib/session";

export default async function MasterLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireMasterAccess();

  return <MasterShell session={session}>{children}</MasterShell>;
}
