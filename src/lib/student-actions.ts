"use server";

import { revalidatePath } from "next/cache";
import { EnrollmentStatus, StudentStatus } from "@prisma/client";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { extractStudentsFromImages } from "@/lib/ai/student-extract";
import { PERMISSIONS } from "@/lib/permissions";
import {
  combineWeightedExamMarks,
  computeClassResults,
  type MarkInput,
} from "@/lib/results";
import { storeUpload } from "@/lib/storage";
import {
  listScanPhotos,
  readScanPhotoBytes,
  verifyScanSessionToken,
} from "@/lib/student-scan";
import { can, requireTenant, type TenantContext } from "@/lib/tenant";

function canViewStudents(tenant: TenantContext) {
  return can(tenant, PERMISSIONS.studentView) || can(tenant, PERMISSIONS.examView);
}

function canManageStudents(tenant: TenantContext) {
  return can(tenant, PERMISSIONS.studentManage) || can(tenant, PERMISSIONS.examUpdate);
}

function normalizeSection(value: string | null | undefined) {
  return (value ?? "").trim().slice(0, 40);
}

function parseDateInput(value: string | null | undefined): Date | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const dt = new Date(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T00:00:00.000Z`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dmyMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, "0");
    const m = dmyMatch[2].padStart(2, "0");
    const dt = new Date(`${dmyMatch[3]}-${m}-${d}T00:00:00.000Z`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function generateStudentCode(year: string) {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `STD-${year.slice(-2)}-${rand}`;
}

export async function uploadStudentPhoto(
  formData: FormData,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: t("Something went wrong.") };
  }
  const stored = await storeUpload(file, "institutions");
  if (!stored.ok) return { ok: false, error: t.text(stored.error) };
  return { ok: true, url: stored.file.url };
}

export async function createStudentAndEnroll(input: {
  academicYear: string;
  classId: string;
  section?: string;
  rollNumber: number;
  studentCode?: string;
  name: string;
  nameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  guardianName?: string;
  guardianNameBn?: string;
  dateOfBirth?: string;
  phone?: string;
  address?: string;
  addressBn?: string;
  bloodGroup?: string;
  photoUrl?: string;
}): Promise<{ ok: true; studentId: string } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const academicYear = input.academicYear.trim();
  const section = normalizeSection(input.section);
  const name = input.name.trim();
  const rollNumber = Math.trunc(input.rollNumber);
  if (!academicYear || !input.classId || !name || !Number.isFinite(rollNumber) || rollNumber < 1) {
    return { ok: false, error: t("Please fill in all required fields.") };
  }

  const existingRoll = await db.studentEnrollment.findFirst({
    where: {
      institutionId: tenant.institution.id,
      academicYear,
      classId: input.classId,
      section,
      rollNumber,
    },
    select: { id: true },
  });
  if (existingRoll) {
    return {
      ok: false,
      error: t("Roll number already exists in this class and section."),
    };
  }

  const studentCode =
    input.studentCode?.trim() || generateStudentCode(academicYear);
  const existingCode = await db.student.findFirst({
    where: {
      institutionId: tenant.institution.id,
      studentCode,
    },
    select: { id: true },
  });
  if (existingCode) {
    return { ok: false, error: t("Student ID already exists.") };
  }

  const created = await db.$transaction(async (tx) => {
    const student = await tx.student.create({
      data: {
        institutionId: tenant.institution.id,
        studentCode,
        name,
        nameBn: input.nameBn?.trim() || null,
        fatherName: input.fatherName?.trim() || null,
        fatherNameBn: input.fatherNameBn?.trim() || null,
        motherName: input.motherName?.trim() || null,
        motherNameBn: input.motherNameBn?.trim() || null,
        guardianName: input.guardianName?.trim() || null,
        guardianNameBn: input.guardianNameBn?.trim() || null,
        dateOfBirth: parseDateInput(input.dateOfBirth),
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        addressBn: input.addressBn?.trim() || null,
        bloodGroup: input.bloodGroup?.trim() || null,
        photoUrl: input.photoUrl?.trim() || null,
        status: StudentStatus.ACTIVE,
      },
      select: { id: true },
    });

    await tx.studentEnrollment.create({
      data: {
        institutionId: tenant.institution.id,
        studentId: student.id,
        academicYear,
        classId: input.classId,
        section,
        rollNumber,
        status: EnrollmentStatus.ENROLLED,
      },
    });

    return student;
  });

  await recordAudit({
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    action: "student.create",
    entityType: "Student",
    entityId: created.id,
    metadata: { academicYear, classId: input.classId, section, rollNumber },
  });

  revalidatePath("/students");
  return { ok: true, studentId: created.id };
}

export async function updateStudentAndEnrollment(input: {
  studentId: string;
  enrollmentId: string;
  classId: string;
  section?: string;
  rollNumber: number;
  studentCode: string;
  name: string;
  nameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  guardianName?: string;
  guardianNameBn?: string;
  dateOfBirth?: string;
  phone?: string;
  address?: string;
  addressBn?: string;
  bloodGroup?: string;
  photoUrl?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const enrollment = await db.studentEnrollment.findFirst({
    where: {
      id: input.enrollmentId,
      studentId: input.studentId,
      institutionId: tenant.institution.id,
    },
    select: { id: true, academicYear: true },
  });
  if (!enrollment) {
    return { ok: false, error: t("Something went wrong.") };
  }

  const section = normalizeSection(input.section);
  const rollNumber = Math.trunc(input.rollNumber);
  const name = input.name.trim();
  const studentCode = input.studentCode.trim();
  if (!name || !studentCode || !Number.isFinite(rollNumber) || rollNumber < 1) {
    return { ok: false, error: t("Please fill in all required fields.") };
  }

  const duplicateRoll = await db.studentEnrollment.findFirst({
    where: {
      institutionId: tenant.institution.id,
      academicYear: enrollment.academicYear,
      classId: input.classId,
      section,
      rollNumber,
      id: { not: enrollment.id },
    },
    select: { id: true },
  });
  if (duplicateRoll) {
    return {
      ok: false,
      error: t("Roll number already exists in this class and section."),
    };
  }

  const duplicateCode = await db.student.findFirst({
    where: {
      institutionId: tenant.institution.id,
      studentCode,
      id: { not: input.studentId },
    },
    select: { id: true },
  });
  if (duplicateCode) {
    return { ok: false, error: t("Student ID already exists.") };
  }

  await db.$transaction([
    db.student.update({
      where: { id: input.studentId },
      data: {
        studentCode,
        name,
        nameBn: input.nameBn?.trim() || null,
        fatherName: input.fatherName?.trim() || null,
        fatherNameBn: input.fatherNameBn?.trim() || null,
        motherName: input.motherName?.trim() || null,
        motherNameBn: input.motherNameBn?.trim() || null,
        guardianName: input.guardianName?.trim() || null,
        guardianNameBn: input.guardianNameBn?.trim() || null,
        dateOfBirth: parseDateInput(input.dateOfBirth),
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        addressBn: input.addressBn?.trim() || null,
        bloodGroup: input.bloodGroup?.trim() || null,
        ...(input.photoUrl !== undefined
          ? { photoUrl: input.photoUrl.trim() || null }
          : {}),
      },
    }),
    db.studentEnrollment.update({
      where: { id: input.enrollmentId },
      data: {
        classId: input.classId,
        section,
        rollNumber,
      },
    }),
  ]);

  revalidatePath("/students");
  return { ok: true };
}

export async function setStudentStatus(input: {
  studentId: string;
  status: StudentStatus;
  statusNote?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const student = await db.student.findFirst({
    where: {
      id: input.studentId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: { id: true },
  });
  if (!student) return { ok: false, error: t("Something went wrong.") };

  await db.student.update({
    where: { id: student.id },
    data: {
      status: input.status,
      statusNote: input.statusNote?.trim() || null,
      statusChangedAt: new Date(),
    },
  });

  await recordAudit({
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    action: "student.status",
    entityType: "Student",
    entityId: student.id,
    metadata: { status: input.status, note: input.statusNote?.trim() || null },
  });

  revalidatePath("/students");
  return { ok: true };
}

export type BulkStudentRow = {
  rollNumber: number;
  name: string;
  nameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  guardianName?: string;
  guardianNameBn?: string;
  dateOfBirth?: string;
  phone?: string;
  address?: string;
  addressBn?: string;
  bloodGroup?: string;
  studentCode?: string;
};

export async function extractStudentsFromScanSession(input: {
  sessionId: string;
  token: string;
  fileNames?: string[];
}): Promise<
  | { ok: true; students: BulkStudentRow[] }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  const verified = verifyScanSessionToken(input.sessionId, input.token);
  if (!verified.ok || verified.institutionId !== tenant.institution.id) {
    return { ok: false, error: t("Something went wrong.") };
  }
  const diskFiles = await listScanPhotos(input.sessionId);
  if (diskFiles.length === 0) {
    return { ok: false, error: t("No photos uploaded yet.") };
  }
  const diskSet = new Set(diskFiles);
  const ordered =
    input.fileNames && input.fileNames.length > 0
      ? input.fileNames.filter((name) => diskSet.has(name))
      : diskFiles;
  const files = ordered.length > 0 ? ordered : diskFiles;
  const images: { bytes: Uint8Array; mimeType: string; fileName: string }[] = [];
  for (const name of files) {
    const file = await readScanPhotoBytes(input.sessionId, name);
    if (file) {
      images.push({
        bytes: new Uint8Array(file.bytes),
        mimeType: file.mimeType,
        fileName: name,
      });
    }
  }
  const result = await extractStudentsFromImages(images);
  if (!result.ok) return { ok: false, error: t.text(result.error) };
  return result;
}

export async function bulkImportStudents(input: {
  academicYear: string;
  classId: string;
  section?: string;
  rows: BulkStudentRow[];
}): Promise<
  | { ok: true; imported: number; skipped: number }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const academicYear = input.academicYear.trim();
  const section = normalizeSection(input.section);
  if (!academicYear || !input.classId || input.rows.length === 0) {
    return { ok: false, error: t("Please fill in all required fields.") };
  }

  const existingEnrollments = await db.studentEnrollment.findMany({
    where: {
      institutionId: tenant.institution.id,
      academicYear,
      classId: input.classId,
      section,
    },
    select: { rollNumber: true },
  });
  const usedRolls = new Set(existingEnrollments.map((r) => r.rollNumber));

  const existingCodes = new Set(
    (
      await db.student.findMany({
        where: { institutionId: tenant.institution.id },
        select: { studentCode: true },
      })
    ).map((s) => s.studentCode),
  );

  let imported = 0;
  let skipped = 0;

  await db.$transaction(async (tx) => {
    for (const row of input.rows) {
      const roll = Math.trunc(row.rollNumber);
      const name = row.name.trim();
      if (!name || !Number.isFinite(roll) || roll < 1 || usedRolls.has(roll)) {
        skipped += 1;
        continue;
      }

      let code = row.studentCode?.trim() || generateStudentCode(academicYear);
      while (existingCodes.has(code)) {
        code = generateStudentCode(academicYear);
      }

      usedRolls.add(roll);
      existingCodes.add(code);

      const student = await tx.student.create({
        data: {
          institutionId: tenant.institution.id,
          studentCode: code,
          name,
          nameBn: row.nameBn?.trim() || null,
          fatherName: row.fatherName?.trim() || null,
          fatherNameBn: row.fatherNameBn?.trim() || null,
          motherName: row.motherName?.trim() || null,
          motherNameBn: row.motherNameBn?.trim() || null,
          guardianName: row.guardianName?.trim() || null,
          guardianNameBn: row.guardianNameBn?.trim() || null,
          dateOfBirth: parseDateInput(row.dateOfBirth),
          phone: row.phone?.trim() || null,
          address: row.address?.trim() || null,
          addressBn: row.addressBn?.trim() || null,
          bloodGroup: row.bloodGroup?.trim() || null,
          status: StudentStatus.ACTIVE,
        },
        select: { id: true },
      });

      await tx.studentEnrollment.create({
        data: {
          institutionId: tenant.institution.id,
          studentId: student.id,
          academicYear,
          classId: input.classId,
          section,
          rollNumber: roll,
          status: EnrollmentStatus.ENROLLED,
        },
      });
      imported += 1;
    }
  });

  revalidatePath("/students");
  return { ok: true, imported, skipped };
}

export type StudentHistoryEntry = {
  enrollmentId: string;
  academicYear: string;
  classId: string;
  className: string;
  classNameBn: string;
  section: string;
  rollNumber: number;
  status: EnrollmentStatus;
  exams: {
    examId: string;
    examName: string;
    countsForResult: boolean;
    totalObtained: number;
    totalFullMarks: number;
    gpa: number;
    grade: string;
    passed: boolean;
  }[];
};

export async function getStudentHistory(studentId: string): Promise<
  | {
      ok: true;
      student: {
        id: string;
        studentCode: string;
        name: string;
        nameBn: string | null;
        guardianName: string | null;
        phone: string | null;
        status: StudentStatus;
        statusNote: string | null;
      };
      history: StudentHistoryEntry[];
    }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canViewStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const student = await db.student.findFirst({
    where: {
      id: studentId,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      studentCode: true,
      name: true,
      nameBn: true,
      guardianName: true,
      phone: true,
      status: true,
      statusNote: true,
      enrollments: {
        orderBy: { academicYear: "desc" },
        select: {
          id: true,
          academicYear: true,
          classId: true,
          section: true,
          rollNumber: true,
          status: true,
          class: { select: { name: true, nameBn: true } },
          marks: {
            select: {
              examId: true,
              subjectId: true,
              cqMarks: true,
              mcqMarks: true,
              practicalMarks: true,
              obtainedMarks: true,
              fullMarks: true,
              isOptional: true,
              isAbsent: true,
              exam: {
                select: {
                  id: true,
                  name: true,
                  countsForResult: true,
                  separatePass: true,
                  passMarkPercent: true,
                },
              },
              subject: {
                select: { name: true, nameBn: true },
              },
            },
          },
        },
      },
    },
  });

  if (!student) return { ok: false, error: t("Something went wrong.") };

  const history: StudentHistoryEntry[] = student.enrollments.map((enr) => {
    const byExam = new Map<
      string,
      {
        examId: string;
        examName: string;
        countsForResult: boolean;
        separatePass: boolean;
        passMarkPercent: number;
        marks: MarkInput[];
      }
    >();

    for (const m of enr.marks) {
      const entry = byExam.get(m.examId) ?? {
        examId: m.examId,
        examName: m.exam.name,
        countsForResult: m.exam.countsForResult,
        separatePass: m.exam.separatePass,
        passMarkPercent: m.exam.passMarkPercent,
        marks: [],
      };
      entry.marks.push({
        subjectId: m.subjectId,
        subjectName: m.subject.name,
        subjectNameBn: m.subject.nameBn,
        cqMarks: m.cqMarks,
        mcqMarks: m.mcqMarks,
        practicalMarks: m.practicalMarks,
        obtainedMarks: m.obtainedMarks,
        fullMarks: m.fullMarks,
        isOptional: m.isOptional,
        isAbsent: m.isAbsent,
      });
      byExam.set(m.examId, entry);
    }

    const exams = Array.from(byExam.values()).map((ex) => {
      const [summary] = computeClassResults(
        [
          {
            enrollmentId: enr.id,
            studentId: student.id,
            studentCode: student.studentCode,
            name: student.name,
            nameBn: student.nameBn,
            section: enr.section,
            rollNumber: enr.rollNumber,
            marks: ex.marks,
          },
        ],
        {
          separatePass: ex.separatePass,
          passMarkPercent: ex.passMarkPercent,
        },
      );
      return {
        examId: ex.examId,
        examName: ex.examName,
        countsForResult: ex.countsForResult,
        totalObtained: summary?.totalObtained ?? 0,
        totalFullMarks: summary?.totalFullMarks ?? 0,
        gpa: summary?.gpa ?? 0,
        grade: summary?.grade ?? "F",
        passed: summary?.passed ?? false,
      };
    });

    return {
      enrollmentId: enr.id,
      academicYear: enr.academicYear,
      classId: enr.classId,
      className: enr.class.name,
      classNameBn: enr.class.nameBn,
      section: enr.section,
      rollNumber: enr.rollNumber,
      status: enr.status,
      exams,
    };
  });

  return {
    ok: true,
    student: {
      id: student.id,
      studentCode: student.studentCode,
      name: student.name,
      nameBn: student.nameBn,
      guardianName: student.guardianName,
      phone: student.phone,
      status: student.status,
      statusNote: student.statusNote,
    },
    history,
  };
}

export type PromotionPreviewRow = {
  enrollmentId: string;
  studentId: string;
  studentCode: string;
  name: string;
  nameBn: string | null;
  section: string;
  oldRoll: number;
  newRoll: number;
  gpa: number;
  grade: string;
  totalObtained: number;
  totalFullMarks: number;
  passed: boolean;
  meritPosition: number | null;
  action: "PROMOTE" | "RETAIN";
};

export async function previewPromotion(input: {
  fromYear: string;
  fromClassId: string;
  fromSection?: string;
  examIds: string[];
}): Promise<
  | { ok: true; rows: PromotionPreviewRow[] }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const section = normalizeSection(input.fromSection);
  const enrollments = await db.studentEnrollment.findMany({
    where: {
      institutionId: tenant.institution.id,
      academicYear: input.fromYear,
      classId: input.fromClassId,
      ...(input.fromSection !== undefined && input.fromSection !== "__ALL__"
        ? { section }
        : {}),
      status: EnrollmentStatus.ENROLLED,
      student: { status: StudentStatus.ACTIVE, deletedAt: null },
    },
    orderBy: { rollNumber: "asc" },
    select: {
      id: true,
      studentId: true,
      section: true,
      rollNumber: true,
      student: {
        select: { studentCode: true, name: true, nameBn: true },
      },
    },
  });

  if (enrollments.length === 0) {
    return { ok: false, error: t("No active students in the source class.") };
  }

  const exams = input.examIds.length
    ? await db.exam.findMany({
        where: {
          id: { in: input.examIds },
          institutionId: tenant.institution.id,
          countsForResult: true,
          deletedAt: null,
        },
        select: {
          id: true,
          weightage: true,
          countsForResult: true,
          separatePass: true,
          passMarkPercent: true,
          marks: {
            where: {
              enrollmentId: { in: enrollments.map((e) => e.id) },
            },
            select: {
              enrollmentId: true,
              subjectId: true,
              cqMarks: true,
              mcqMarks: true,
              practicalMarks: true,
              obtainedMarks: true,
              fullMarks: true,
              isOptional: true,
              isAbsent: true,
              subject: { select: { name: true, nameBn: true } },
            },
          },
        },
      })
    : [];

  const examInputs = exams.map((exam) => {
    const marksByEnrollment = new Map<string, MarkInput[]>();
    for (const m of exam.marks) {
      const list = marksByEnrollment.get(m.enrollmentId) ?? [];
      list.push({
        subjectId: m.subjectId,
        subjectName: m.subject.name,
        subjectNameBn: m.subject.nameBn,
        cqMarks: m.cqMarks,
        mcqMarks: m.mcqMarks,
        practicalMarks: m.practicalMarks,
        obtainedMarks: m.obtainedMarks,
        fullMarks: m.fullMarks,
        isOptional: m.isOptional,
        isAbsent: m.isAbsent,
      });
      marksByEnrollment.set(m.enrollmentId, list);
    }
    return {
      examId: exam.id,
      weightage: exam.weightage,
      countsForResult: exam.countsForResult,
      marksByEnrollment,
    };
  });

  const combined = combineWeightedExamMarks(
    examInputs,
    enrollments.map((e) => ({
      enrollmentId: e.id,
      studentId: e.studentId,
      studentCode: e.student.studentCode,
      name: e.student.name,
      nameBn: e.student.nameBn,
      section: e.section,
      rollNumber: e.rollNumber,
    })),
  );

  const separatePass = exams.some((e) => e.separatePass);
  const passMarkPercent = exams[0]?.passMarkPercent ?? 33;
  const summaries = computeClassResults(combined, {
    separatePass,
    passMarkPercent,
  });

  // Sort by merit: passed first (by meritPosition), then failed (by totalObtained desc, old roll asc)
  const ordered = [...summaries].sort((a, b) => {
    if (a.passed !== b.passed) return a.passed ? -1 : 1;
    if (a.meritPosition != null && b.meritPosition != null) {
      return a.meritPosition - b.meritPosition;
    }
    if (b.totalObtained !== a.totalObtained) {
      return b.totalObtained - a.totalObtained;
    }
    return a.rollNumber - b.rollNumber;
  });

  const rows: PromotionPreviewRow[] = ordered.map((s, idx) => ({
    enrollmentId: s.enrollmentId,
    studentId: s.studentId,
    studentCode: s.studentCode,
    name: s.name,
    nameBn: s.nameBn,
    section: s.section,
    oldRoll: s.rollNumber,
    newRoll: idx + 1,
    gpa: s.gpa,
    grade: s.grade,
    totalObtained: s.totalObtained,
    totalFullMarks: s.totalFullMarks,
    passed: s.passed,
    meritPosition: s.meritPosition,
    action: s.passed || exams.length === 0 ? "PROMOTE" : "RETAIN",
  }));

  return { ok: true, rows };
}

export async function executePromotion(input: {
  fromClassId: string;
  toYear: string;
  toClassId: string;
  toSection?: string;
  entries: {
    enrollmentId: string;
    studentId: string;
    action: "PROMOTE" | "RETAIN";
    newRollNumber: number;
  }[];
}): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageStudents(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }

  const toYear = input.toYear.trim();
  const toSection = normalizeSection(input.toSection);
  if (!toYear || !input.toClassId || input.entries.length === 0) {
    return { ok: false, error: t("Please fill in all required fields.") };
  }

  let promotedRoll = 1;
  let retainedRoll = 1;

  // Determine next free roll numbers in target year/class/section
  const existingTarget = await db.studentEnrollment.findMany({
    where: {
      institutionId: tenant.institution.id,
      academicYear: toYear,
      classId: input.toClassId,
      section: toSection,
    },
    select: { rollNumber: true },
  });
  const usedTargetRolls = new Set(existingTarget.map((r) => r.rollNumber));

  const existingRetain = await db.studentEnrollment.findMany({
    where: {
      institutionId: tenant.institution.id,
      academicYear: toYear,
      classId: input.fromClassId,
      section: toSection,
    },
    select: { rollNumber: true },
  });
  const usedRetainRolls = new Set(existingRetain.map((r) => r.rollNumber));

  let count = 0;

  await db.$transaction(async (tx) => {
    for (const entry of input.entries) {
      const alreadyEnrolled = await tx.studentEnrollment.findFirst({
        where: {
          institutionId: tenant.institution.id,
          academicYear: toYear,
          studentId: entry.studentId,
        },
        select: { id: true },
      });
      if (alreadyEnrolled) continue;

      const isPromote = entry.action === "PROMOTE";
      const targetClassId = isPromote ? input.toClassId : input.fromClassId;
      const used = isPromote ? usedTargetRolls : usedRetainRolls;

      let roll = Math.trunc(entry.newRollNumber);
      if (!Number.isFinite(roll) || roll < 1 || used.has(roll)) {
        if (isPromote) {
          while (used.has(promotedRoll)) promotedRoll += 1;
          roll = promotedRoll;
        } else {
          while (used.has(retainedRoll)) retainedRoll += 1;
          roll = retainedRoll;
        }
      }
      used.add(roll);

      await tx.studentEnrollment.update({
        where: { id: entry.enrollmentId },
        data: {
          status: isPromote
            ? EnrollmentStatus.PROMOTED
            : EnrollmentStatus.RETAINED,
        },
      });

      await tx.studentEnrollment.create({
        data: {
          institutionId: tenant.institution.id,
          studentId: entry.studentId,
          academicYear: toYear,
          classId: targetClassId,
          section: toSection,
          rollNumber: roll,
          status: EnrollmentStatus.ENROLLED,
          promotedFromId: entry.enrollmentId,
        },
      });
      count += 1;
    }
  });

  await recordAudit({
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    action: "student.promote",
    entityType: "Class",
    entityId: input.toClassId,
    metadata: { toYear, count },
  });

  revalidatePath("/students");
  revalidatePath("/attendance");
  return { ok: true, count };
}
