import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  canAccessPaper,
  resolvePaperScope,
  resolveQuestionScope,
} from "@/lib/paper-access";
import { parseBoardYearParam } from "@/lib/board-questions";
import { searchPaperQuestions } from "@/lib/paper-queries";
import { PERMISSIONS } from "@/lib/permissions";
import { parseQuestionTypeFilter } from "@/lib/question-type-filter";
import { chapterInClassCurriculum } from "@/lib/taxonomy-alias";
import { can, getTenantContext, tenantViewer } from "@/lib/tenant";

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
  const viewer = tenantViewer(tenant);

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
  const cursor = url.searchParams.get("cursor");
  const chapterId = url.searchParams.get("chapterId") || null;
  const rawBank = url.searchParams.get("bank");
  const bank: "all" | "global" | "board" | "library" =
    rawBank === "global" || rawBank === "board" || rawBank === "library"
      ? rawBank
      : "all";
  const boardName = (url.searchParams.get("boardName") || "").trim().slice(0, 60) || null;
  const boardYear = parseBoardYearParam(url.searchParams.get("boardYear"));
  const questionType = url.searchParams.get("questionType") ?? "";
  const pickedType = questionType
    ? parseQuestionTypeFilter(questionType)
    : {
        questionTypeKey: "",
        sourceType: (url.searchParams.get("sourceType") || "").trim().slice(0, 80),
      };
  const questionTypeKey = pickedType.questionTypeKey || null;
  const sourceType = pickedType.sourceType || null;

  if (
    chapterId &&
    !(await chapterInClassCurriculum(chapterId, paper.classId, paper.subjectId))
  ) {
    return NextResponse.json({ error: "Unknown chapter" }, { status: 400 });
  }

  const result = await searchPaperQuestions({
    viewer,
    questionScope: resolveQuestionScope(viewer, tenant.membership?.permissions),
    institutionId: tenant.institution.id,
    paperClassId: paper.classId,
    paperSubjectId: paper.subjectId,
    paperType: paper.paperType,
    q,
    chapterId,
    questionTypeKey,
    sourceType,
    bank,
    boardName,
    boardYear,
    cursor,
  });

  return NextResponse.json(result);
}
