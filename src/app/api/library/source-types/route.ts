import { NextResponse } from "next/server";
import {
  listLibrarySourceTypes,
  parseLibraryFilters,
} from "@/lib/library-queries";
import { resolveQuestionScope } from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { can, getTenantContext, tenantViewer } from "@/lib/tenant";

export async function GET(request: Request) {
  const tenant = await getTenantContext();
  if (!tenant) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (
    !can(tenant, PERMISSIONS.libraryView) &&
    !can(tenant, PERMISSIONS.questionView)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const search: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    search[key] = value;
  });
  const viewer = tenantViewer(tenant);

  const sourceTypes = await listLibrarySourceTypes({
    institutionId: tenant.institution.id,
    userId: tenant.user.id,
    questionScope: resolveQuestionScope(viewer, tenant.membership?.permissions),
    filters: parseLibraryFilters(search),
  });

  return NextResponse.json({ sourceTypes });
}
