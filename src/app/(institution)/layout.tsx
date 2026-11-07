import { InstitutionShell } from "@/components/app-shell/institution-shell";
import { requireTenant } from "@/lib/tenant";

export default async function InstitutionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const tenant = await requireTenant();

  return <InstitutionShell tenant={tenant}>{children}</InstitutionShell>;
}
