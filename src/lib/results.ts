/**
 * Grading, GPA, merit ranking, and promotion calculation helpers.
 * Uses the standard Bangladesh 5.00 GPA scale with optional 4th-subject bonus
 * and optional separate CQ/MCQ pass checks.
 */

export type LetterGrade = "A+" | "A" | "A-" | "B" | "C" | "D" | "F";

export const GPA_SCALE: { minPct: number; grade: LetterGrade; gpa: number }[] = [
  { minPct: 80, grade: "A+", gpa: 5.0 },
  { minPct: 70, grade: "A", gpa: 4.0 },
  { minPct: 60, grade: "A-", gpa: 3.5 },
  { minPct: 50, grade: "B", gpa: 3.0 },
  { minPct: 40, grade: "C", gpa: 2.0 },
  { minPct: 33, grade: "D", gpa: 1.0 },
  { minPct: 0, grade: "F", gpa: 0.0 },
];

export function gradeForPercentage(
  percentage: number,
  passMarkPercent = 33,
): { grade: LetterGrade; gpa: number; passed: boolean } {
  if (!Number.isFinite(percentage) || percentage < passMarkPercent) {
    return { grade: "F", gpa: 0, passed: false };
  }
  for (const band of GPA_SCALE) {
    if (percentage >= band.minPct) {
      return { grade: band.grade, gpa: band.gpa, passed: band.grade !== "F" };
    }
  }
  return { grade: "F", gpa: 0, passed: false };
}

export function letterGradeForGpa(gpa: number, passed: boolean): LetterGrade {
  if (!passed || gpa <= 0) return "F";
  if (gpa >= 5.0) return "A+";
  if (gpa >= 4.0) return "A";
  if (gpa >= 3.5) return "A-";
  if (gpa >= 3.0) return "B";
  if (gpa >= 2.0) return "C";
  if (gpa >= 1.0) return "D";
  return "F";
}

export type MarkInput = {
  subjectId: string;
  subjectName: string;
  subjectNameBn?: string | null;
  cqMarks?: number | null;
  mcqMarks?: number | null;
  practicalMarks?: number | null;
  obtainedMarks: number;
  fullMarks: number;
  cqFullMarks?: number | null;
  mcqFullMarks?: number | null;
  practicalFullMarks?: number | null;
  isOptional?: boolean;
  isAbsent?: boolean;
};

export type SubjectResult = {
  subjectId: string;
  subjectName: string;
  subjectNameBn: string | null;
  cqMarks: number | null;
  mcqMarks: number | null;
  practicalMarks: number | null;
  obtainedMarks: number;
  fullMarks: number;
  percentage: number;
  grade: LetterGrade;
  gpa: number;
  passed: boolean;
  isOptional: boolean;
  isAbsent: boolean;
};

export function resolveTotalObtained(mark: {
  cqMarks?: number | null;
  mcqMarks?: number | null;
  practicalMarks?: number | null;
  obtainedMarks: number;
  isAbsent?: boolean;
}): number {
  if (mark.isAbsent) return 0;
  const hasSplit =
    mark.cqMarks != null || mark.mcqMarks != null || mark.practicalMarks != null;
  if (hasSplit) {
    return (
      (mark.cqMarks ?? 0) +
      (mark.mcqMarks ?? 0) +
      (mark.practicalMarks ?? 0)
    );
  }
  return mark.obtainedMarks;
}

export function evaluateSubjectMark(
  mark: MarkInput,
  options?: { separatePass?: boolean; passMarkPercent?: number },
): SubjectResult {
  const passMarkPercent = options?.passMarkPercent ?? 33;
  const separatePass = options?.separatePass ?? false;
  const isAbsent = Boolean(mark.isAbsent);
  const fullMarks = Math.max(0, mark.fullMarks);
  const obtained = isAbsent ? 0 : Math.max(0, resolveTotalObtained(mark));
  const percentage = fullMarks > 0 ? (obtained / fullMarks) * 100 : 0;

  let passed = !isAbsent && fullMarks > 0 && percentage >= passMarkPercent;

  if (passed && separatePass) {
    if (mark.cqFullMarks && mark.cqFullMarks > 0 && mark.cqMarks != null) {
      if ((mark.cqMarks / mark.cqFullMarks) * 100 < passMarkPercent) {
        passed = false;
      }
    }
    if (mark.mcqFullMarks && mark.mcqFullMarks > 0 && mark.mcqMarks != null) {
      if ((mark.mcqMarks / mark.mcqFullMarks) * 100 < passMarkPercent) {
        passed = false;
      }
    }
    if (
      mark.practicalFullMarks &&
      mark.practicalFullMarks > 0 &&
      mark.practicalMarks != null
    ) {
      if (
        (mark.practicalMarks / mark.practicalFullMarks) * 100 <
        passMarkPercent
      ) {
        passed = false;
      }
    }
  }

  const band = passed
    ? gradeForPercentage(percentage, passMarkPercent)
    : { grade: "F" as const, gpa: 0, passed: false };

  return {
    subjectId: mark.subjectId,
    subjectName: mark.subjectName,
    subjectNameBn: mark.subjectNameBn ?? null,
    cqMarks: mark.cqMarks ?? null,
    mcqMarks: mark.mcqMarks ?? null,
    practicalMarks: mark.practicalMarks ?? null,
    obtainedMarks: Number(obtained.toFixed(2)),
    fullMarks: Number(fullMarks.toFixed(2)),
    percentage: Number(percentage.toFixed(2)),
    grade: band.grade,
    gpa: band.gpa,
    passed: band.passed,
    isOptional: Boolean(mark.isOptional),
    isAbsent,
  };
}

export type StudentResultInput = {
  enrollmentId: string;
  studentId: string;
  studentCode: string;
  name: string;
  nameBn?: string | null;
  section?: string;
  rollNumber: number;
  marks: MarkInput[];
};

export type StudentResultSummary = {
  enrollmentId: string;
  studentId: string;
  studentCode: string;
  name: string;
  nameBn: string | null;
  section: string;
  rollNumber: number;
  subjects: SubjectResult[];
  totalObtained: number;
  totalFullMarks: number;
  percentage: number;
  gpa: number;
  grade: LetterGrade;
  passed: boolean;
  failedSubjects: number;
  meritPosition: number | null;
};

export function computeClassResults(
  students: StudentResultInput[],
  options?: { separatePass?: boolean; passMarkPercent?: number },
): StudentResultSummary[] {
  const summaries: StudentResultSummary[] = students.map((student) => {
    const subjects = student.marks.map((mark) =>
      evaluateSubjectMark(mark, options),
    );
    const compulsory = subjects.filter((s) => !s.isOptional);
    const optional = subjects.filter((s) => s.isOptional);

    const totalObtained = subjects.reduce((sum, s) => sum + s.obtainedMarks, 0);
    const totalFullMarks = subjects.reduce((sum, s) => sum + s.fullMarks, 0);
    const percentage =
      totalFullMarks > 0 ? (totalObtained / totalFullMarks) * 100 : 0;

    const failedSubjects = compulsory.filter((s) => !s.passed).length;
    const passed = compulsory.length > 0 && failedSubjects === 0;

    let gpa = 0;
    if (passed && compulsory.length > 0) {
      const basePoints = compulsory.reduce((sum, s) => sum + s.gpa, 0);
      const optionalBonus = optional.reduce(
        (sum, s) => sum + Math.max(0, s.gpa - 2.0),
        0,
      );
      gpa = Math.min(5.0, (basePoints + optionalBonus) / compulsory.length);
    }

    const roundedGpa = Number(gpa.toFixed(2));
    return {
      enrollmentId: student.enrollmentId,
      studentId: student.studentId,
      studentCode: student.studentCode,
      name: student.name,
      nameBn: student.nameBn ?? null,
      section: student.section ?? "",
      rollNumber: student.rollNumber,
      subjects,
      totalObtained: Number(totalObtained.toFixed(2)),
      totalFullMarks: Number(totalFullMarks.toFixed(2)),
      percentage: Number(percentage.toFixed(2)),
      gpa: roundedGpa,
      grade: letterGradeForGpa(roundedGpa, passed),
      passed,
      failedSubjects,
      meritPosition: null,
    };
  });

  // Rank passed students first by GPA desc, then totalObtained desc, then rollNumber asc.
  const passedSorted = summaries
    .filter((s) => s.passed)
    .sort((a, b) => {
      if (b.gpa !== a.gpa) return b.gpa - a.gpa;
      if (b.totalObtained !== a.totalObtained) {
        return b.totalObtained - a.totalObtained;
      }
      return a.rollNumber - b.rollNumber;
    });

  passedSorted.forEach((entry, index) => {
    entry.meritPosition = index + 1;
  });

  return summaries;
}

/**
 * Combines marks from multiple result-counting exams (e.g. Half-Yearly + Annual)
 * using each exam's `weightage` into a single `StudentResultInput[]` list ready
 * for `computeClassResults` and year-end promotion ranking.
 */
export function combineWeightedExamMarks(
  exams: {
    examId: string;
    weightage: number;
    countsForResult: boolean;
    marksByEnrollment: Map<string, MarkInput[]>;
  }[],
  enrollments: {
    enrollmentId: string;
    studentId: string;
    studentCode: string;
    name: string;
    nameBn?: string | null;
    section?: string;
    rollNumber: number;
  }[],
): StudentResultInput[] {
  const activeExams = exams.filter((e) => e.countsForResult && e.weightage > 0);
  const totalWeight = activeExams.reduce((sum, e) => sum + e.weightage, 0);
  if (activeExams.length === 0 || totalWeight <= 0) {
    return enrollments.map((e) => ({ ...e, marks: [] }));
  }

  return enrollments.map((enrollment) => {
    const bySubject = new Map<
      string,
      {
        subjectId: string;
        subjectName: string;
        subjectNameBn: string | null;
        obtainedSum: number;
        fullSum: number;
        isOptional: boolean;
        anyAbsent: boolean;
      }
    >();

    for (const exam of activeExams) {
      const factor = exam.weightage / totalWeight;
      const list = exam.marksByEnrollment.get(enrollment.enrollmentId) ?? [];
      for (const mark of list) {
        const obtained = resolveTotalObtained(mark);
        const existing = bySubject.get(mark.subjectId);
        if (existing) {
          existing.obtainedSum += obtained * factor;
          existing.fullSum += mark.fullMarks * factor;
          existing.isOptional = existing.isOptional || Boolean(mark.isOptional);
          existing.anyAbsent = existing.anyAbsent || Boolean(mark.isAbsent);
        } else {
          bySubject.set(mark.subjectId, {
            subjectId: mark.subjectId,
            subjectName: mark.subjectName,
            subjectNameBn: mark.subjectNameBn ?? null,
            obtainedSum: obtained * factor,
            fullSum: mark.fullMarks * factor,
            isOptional: Boolean(mark.isOptional),
            anyAbsent: Boolean(mark.isAbsent),
          });
        }
      }
    }

    const combinedMarks: MarkInput[] = Array.from(bySubject.values()).map(
      (entry) => ({
        subjectId: entry.subjectId,
        subjectName: entry.subjectName,
        subjectNameBn: entry.subjectNameBn,
        obtainedMarks: Number(entry.obtainedSum.toFixed(2)),
        fullMarks: Number(entry.fullSum.toFixed(2)),
        isOptional: entry.isOptional,
        isAbsent: entry.anyAbsent && entry.obtainedSum === 0,
      }),
    );

    return {
      ...enrollment,
      marks: combinedMarks,
    };
  });
}
