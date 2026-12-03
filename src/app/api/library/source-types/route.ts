import { NextResponse } from "next/server";
import {
  listLibraryQuestionTypes,
  parseLibraryFilters,
} from "@/lib/library-queries";
import { resolveQuestionScope } from "@/lib/paper-access";
import { PERMISSIONS } from "@/lib/permissions";
import { loadSectionTypes } from "@/lib/section-types";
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

  const [{ keys, sourceTypes }, types] = await Promise.all([
    listLibraryQuestionTypes({
      institutionId: tenant.institution.id,
      userId: tenant.user.id,
      questionScope: resolveQuestionScope(viewer, tenant.membership?.permissions),
      filters: parseLibraryFilters(search),
    }),
    loadSectionTypes(),
  ]);

  const questionTypes = keys.map((key) => {
    const type = types.find((entry) => entry.key === key);
    return { key, label: type?.label ?? key, labelBn: type?.labelBn ?? key };
  });

  return NextResponse.json({ sourceTypes, questionTypes });
}
