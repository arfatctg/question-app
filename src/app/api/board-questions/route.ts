import { NextResponse } from "next/server";
import {
  listBoardPaperSets,
  listBoardQuestions,
  listTestPaperSets,
  parseBoardFilters,
} from "@/lib/board-question-queries";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { resolveClassSubject } from "@/lib/taxonomy-alias";
import { can, getTenantContext } from "@/lib/tenant";

export async function GET(request: Request) {
  const tenant = await getTenantContext();
  if (!tenant) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

  const mode = url.searchParams.get("mode") || "questions";
  const filters = parseBoardFilters(search);
  const enabledLevels = tenant.institution.enabledClassLevels;

  if (mode === "chapters") {
    if (!filters.classId || !filters.subjectId) {
      return NextResponse.json({ chapters: [] });
    }
    const cs = await resolveClassSubject(filters.classId, filters.subjectId);
    if (!cs) return NextResponse.json({ chapters: [] });
    const chapters = await db.chapter.findMany({
      where: { classSubjectId: cs.id },
      orderBy: [{ order: "asc" }, { title: "asc" }],
      select: { id: true, title: true, titleBn: true },
    });
    return NextResponse.json({ chapters });
  }

  const offsetParam = Number.parseInt(url.searchParams.get("offset") ?? "0", 10);
  const limitParam = Number.parseInt(url.searchParams.get("limit") ?? "18", 10);
  const offset = Number.isFinite(offsetParam) ? offsetParam : 0;
  const limit = Number.isFinite(limitParam) ? limitParam : 18;

  if (mode === "papers") {
    const page = await listBoardPaperSets({
      enabledClassLevels: enabledLevels,
      filters,
      offset,
      limit,
    });
    return NextResponse.json(page);
  }

  if (mode === "test_papers") {
    const page = await listTestPaperSets({
      enabledClassLevels: enabledLevels,
      filters,
      offset,
      limit,
    });
    return NextResponse.json(page);
  }

  const page = await listBoardQuestions({
    enabledClassLevels: enabledLevels,
    filters,
    cursor: url.searchParams.get("cursor"),
  });

  return NextResponse.json(page);
}
