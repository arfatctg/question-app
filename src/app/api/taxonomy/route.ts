import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { toQuestionTypeOption } from "@/lib/group-kinds";
import { PERMISSIONS } from "@/lib/permissions";
import { sectionTypesForClassSubject } from "@/lib/section-types";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";
import { can, getTenantContext } from "@/lib/tenant";

export async function GET(request: Request) {
  const tenant = await getTenantContext();
  if (
    !tenant ||
    (!can(tenant, PERMISSIONS.questionView) &&
      !can(tenant, PERMISSIONS.questionCreate) &&
      !can(tenant, PERMISSIONS.questionImport))
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const classId = url.searchParams.get("classId")?.trim();
  const subjectId = url.searchParams.get("subjectId")?.trim();
  const classSubjectId = url.searchParams.get("classSubjectId")?.trim();

  if (classId && subjectId) {
    const types = await sectionTypesForClassSubject(classId, subjectId);
    return NextResponse.json({
      questionTypes: types.map(toQuestionTypeOption),
    });
  }

  if (classSubjectId) {
    const link = await db.classSubject.findUnique({
      where: { id: classSubjectId },
      select: { classId: true, subjectId: true },
    });
    const [chapters, questionTypes] = await Promise.all([
      db.chapter.findMany({
        where: { classSubjectId },
        orderBy: { order: "asc" },
        select: {
          id: true,
          title: true,
          titleBn: true,
          lessons: {
            orderBy: { order: "asc" },
            select: { id: true, title: true, titleBn: true },
          },
        },
      }),
      link
        ? sectionTypesForClassSubject(link.classId, link.subjectId).then(
            (types) => types.map(toQuestionTypeOption),
          )
        : Promise.resolve([]),
    ]);
    return NextResponse.json({ chapters, questionTypes });
  }

  if (classId) {
    // A class that shares a curriculum lists the owner's subjects.
    const ownerId = await curriculumOwnerClassId(classId);
    const links = await db.classSubject.findMany({
      where: { classId: ownerId, isActive: true, subject: { isActive: true } },
      orderBy: { subject: { name: "asc" } },
      select: {
        id: true,
        classId: true,
        subject: { select: { id: true, name: true, nameBn: true } },
      },
    });
    return NextResponse.json({
      subjects: links.map((link) => ({
        classSubjectId: link.id,
        // The class that owns the curriculum these subjects come from, so a
        // shared class (10 → 9) can match the same section-type targets.
        classId: link.classId,
        id: link.subject.id,
        name: link.subject.name,
        nameBn: link.subject.nameBn,
      })),
    });
  }

  return NextResponse.json(
    { error: "classId or classSubjectId is required" },
    { status: 400 },
  );
}
