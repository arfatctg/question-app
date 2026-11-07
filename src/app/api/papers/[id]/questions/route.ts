import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  canAccessPaper,
  resolvePaperScope,
  resolveQuestionScope,
} from "@/lib/paper-access";
import { searchPaperQuestions } from "@/lib/paper-queries";
import { PERMISSIONS } from "@/lib/permissions";
import { can, getTenantContext } from "@/lib/tenant";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const tenant = await getTenantContext();
  if (!tenant) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can(tenant, PERMISSIONS.questionView)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const viewer = {
    userId: tenant.user.id,
    institutionId: tenant.institution.id,
    isPlatformAdmin: tenant.user.isPlatformAdmin,
  };

  const paper = await db.paper.findFirst({
    where: {
      id,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      institutionId: true,
      classId: true,
      subjectId: true,
      paperType: true,
      createdById: true,
      exam: { select: { assigneeId: true, createdById: true } },
    },
  });

  const paperScope = resolvePaperScope(
    viewer,
    tenant.membership?.permissions,
    PERMISSIONS.paperView,
  );
  if (!paper || !canAccessPaper(viewer, paperScope, paper)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const typeParam = url.searchParams.get("type") ?? "paper";
  const type =
    typeParam === "MCQ" || typeParam === "CQ"
      ? typeParam
      : typeParam === "all"
        ? "all"
        : undefined;
  const cursor = url.searchParams.get("cursor");
  const scopeParam = url.searchParams.get("scope");

  const result = await searchPaperQuestions({
    viewer,
    questionScope: resolveQuestionScope(viewer, tenant.membership?.permissions),
    institutionId: tenant.institution.id,
    paperClassId: paper.classId,
    paperSubjectId: paper.subjectId,
    paperType: paper.paperType,
    q,
    type: type ?? paper.paperType,
    subjectOnly: scopeParam !== "all",
    cursor,
  });

  return NextResponse.json(result);
}
