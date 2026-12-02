import { NextResponse } from "next/server";
import { generationDenial } from "@/lib/ai/generation-grant";
import {
  listCurriculumQuestionTypes,
  listTaxonomyChapters,
  listTaxonomyClasses,
  listTaxonomySubjects,
} from "@/lib/generation-sources";
import { getTenantContext } from "@/lib/tenant";

export async function GET(request: Request) {
  const tenant = await getTenantContext();
  if (!tenant) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const denial = await generationDenial(tenant, "curriculum");
  if (denial) {
    return NextResponse.json({ error: denial }, { status: 403 });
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
