import { NextResponse } from "next/server";
import { generationDenial } from "@/lib/ai/generation-grant";
import {
  listSourceChapters,
  listSourceClasses,
  listSourceSubjects,
} from "@/lib/generation-sources";
import { getBooksEnabled } from "@/lib/platform-settings";
import { getTenantContext } from "@/lib/tenant";

export async function GET(request: Request) {
  const tenant = await getTenantContext();
  if (!tenant) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!(await getBooksEnabled())) {
    return NextResponse.json({ error: "Textbooks are turned off." }, { status: 404 });
  }

  const denial = await generationDenial(tenant, "books");
  if (denial) {
    return NextResponse.json({ error: denial }, { status: 403 });
  }

  const url = new URL(request.url);
  const classId = url.searchParams.get("classId")?.trim();
  const classSubjectId = url.searchParams.get("classSubjectId")?.trim();

  if (classSubjectId) {
    return NextResponse.json({
      chapters: await listSourceChapters(classSubjectId),
    });
  }

  if (classId) {
    return NextResponse.json({ subjects: await listSourceSubjects(classId) });
  }

  return NextResponse.json({ classes: await listSourceClasses() });
}
