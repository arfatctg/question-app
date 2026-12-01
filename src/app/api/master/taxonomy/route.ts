import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { toQuestionTypeOption } from "@/lib/group-kinds";
import { PERMISSIONS } from "@/lib/permissions";
import { sectionTypesForClassSubject } from "@/lib/section-types";
import { canMaster } from "@/lib/session";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";

export async function GET(request: Request) {
  const session = await auth();
  if (
    !canMaster(session, PERMISSIONS.questionView) &&
    !canMaster(session, PERMISSIONS.questionCreate) &&
    !canMaster(session, PERMISSIONS.questionUpdate) &&
    !canMaster(session, PERMISSIONS.questionImport)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const classId = url.searchParams.get("classId")?.trim();
  const classSubjectId = url.searchParams.get("classSubjectId")?.trim();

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
        subject: { select: { id: true, name: true, nameBn: true } },
      },
    });
    return NextResponse.json({
      subjects: links.map((link) => ({
        classSubjectId: link.id,
        id: link.subject.id,
        name: link.subject.name,
        nameBn: link.subject.nameBn,
      })),
    });
  }

  return NextResponse.json({ error: "classId or classSubjectId is required" }, { status: 400 });
}
