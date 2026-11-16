import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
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
  const classSubjectId = url.searchParams.get("classSubjectId")?.trim();

  if (classSubjectId) {
    const chapters = await db.chapter.findMany({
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
    });
    return NextResponse.json({ chapters });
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

  return NextResponse.json(
    { error: "classId or classSubjectId is required" },
    { status: 400 },
  );
}
