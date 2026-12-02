import { NextResponse } from "next/server";
import { auth } from "@/auth";
import {
  listCurriculumQuestionTypes,
  listTaxonomyChapters,
  listTaxonomyClasses,
  listTaxonomySubjects,
} from "@/lib/generation-sources";
import { PERMISSIONS } from "@/lib/permissions";
import { canMaster } from "@/lib/session";

export async function GET(request: Request) {
  const session = await auth();
  if (!canMaster(session, PERMISSIONS.questionGenerate)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const classId = url.searchParams.get("classId")?.trim();
  const classSubjectId = url.searchParams.get("classSubjectId")?.trim();

  if (classSubjectId) {
    const [chapters, questionTypes] = await Promise.all([
      listTaxonomyChapters(classSubjectId),
      listCurriculumQuestionTypes(classSubjectId),
    ]);
    return NextResponse.json({ chapters, questionTypes });
  }

  if (classId) {
    return NextResponse.json({ subjects: await listTaxonomySubjects(classId) });
  }

  return NextResponse.json({ classes: await listTaxonomyClasses() });
}
