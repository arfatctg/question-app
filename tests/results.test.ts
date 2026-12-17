import { describe, expect, it } from "vitest";
import {
  combineWeightedExamMarks,
  computeClassResults,
  evaluateSubjectMark,
  gradeForPercentage,
} from "@/lib/results";

describe("grading and result calculation", () => {
  it("maps percentages to the Bangladesh 5.00 GPA scale", () => {
    expect(gradeForPercentage(85)).toEqual({ grade: "A+", gpa: 5.0, passed: true });
    expect(gradeForPercentage(72)).toEqual({ grade: "A", gpa: 4.0, passed: true });
    expect(gradeForPercentage(60)).toEqual({ grade: "A-", gpa: 3.5, passed: true });
    expect(gradeForPercentage(50)).toEqual({ grade: "B", gpa: 3.0, passed: true });
    expect(gradeForPercentage(40)).toEqual({ grade: "C", gpa: 2.0, passed: true });
    expect(gradeForPercentage(33)).toEqual({ grade: "D", gpa: 1.0, passed: true });
    expect(gradeForPercentage(32.5)).toEqual({ grade: "F", gpa: 0, passed: false });
  });

  it("enforces separate CQ and MCQ pass when separatePass is enabled", () => {
    const combinedOnly = evaluateSubjectMark(
      {
        subjectId: "math",
        subjectName: "Mathematics",
        cqMarks: 40,
        mcqMarks: 5,
        obtainedMarks: 45,
        fullMarks: 100,
        cqFullMarks: 70,
        mcqFullMarks: 30,
      },
      { separatePass: false },
    );
    expect(combinedOnly.passed).toBe(true);
    expect(combinedOnly.grade).toBe("C");

    const separate = evaluateSubjectMark(
      {
        subjectId: "math",
        subjectName: "Mathematics",
        cqMarks: 40,
        mcqMarks: 5,
        obtainedMarks: 45,
        fullMarks: 100,
        cqFullMarks: 70,
        mcqFullMarks: 30,
      },
      { separatePass: true },
    );
    expect(separate.passed).toBe(false);
    expect(separate.grade).toBe("F");
    expect(separate.gpa).toBe(0);
  });

  it("calculates GPA with optional 4th-subject bonus and merit positions", () => {
    const results = computeClassResults([
      {
        enrollmentId: "e1",
        studentId: "s1",
        studentCode: "STD-1",
        name: "Ayesha",
        rollNumber: 2,
        marks: [
          { subjectId: "bn", subjectName: "Bangla", obtainedMarks: 75, fullMarks: 100 }, // 4.0
          { subjectId: "en", subjectName: "English", obtainedMarks: 72, fullMarks: 100 }, // 4.0
          { subjectId: "ag", subjectName: "Agriculture", obtainedMarks: 82, fullMarks: 100, isOptional: true }, // 5.0 -> +3.0 bonus / 2 = 5.0
        ],
      },
      {
        enrollmentId: "e2",
        studentId: "s2",
        studentCode: "STD-2",
        name: "Rahim",
        rollNumber: 1,
        marks: [
          { subjectId: "bn", subjectName: "Bangla", obtainedMarks: 85, fullMarks: 100 }, // 5.0
          { subjectId: "en", subjectName: "English", obtainedMarks: 25, fullMarks: 100 }, // F -> overall fail
        ],
      },
    ]);

    const ayesha = results.find((r) => r.enrollmentId === "e1")!;
    const rahim = results.find((r) => r.enrollmentId === "e2")!;

    expect(ayesha.passed).toBe(true);
    expect(ayesha.gpa).toBe(5.0);
    expect(ayesha.meritPosition).toBe(1);

    expect(rahim.passed).toBe(false);
    expect(rahim.gpa).toBe(0);
    expect(rahim.grade).toBe("F");
    expect(rahim.meritPosition).toBeNull();
  });

  it("excludes countsForResult=false exams when combining weighted marks", () => {
    const combined = combineWeightedExamMarks(
      [
        {
          examId: "ct1",
          weightage: 100,
          countsForResult: false,
          marksByEnrollment: new Map([
            [
              "e1",
              [{ subjectId: "bn", subjectName: "Bangla", obtainedMarks: 10, fullMarks: 20 }],
            ],
          ]),
        },
        {
          examId: "annual",
          weightage: 100,
          countsForResult: true,
          marksByEnrollment: new Map([
            [
              "e1",
              [{ subjectId: "bn", subjectName: "Bangla", obtainedMarks: 84, fullMarks: 100 }],
            ],
          ]),
        },
      ],
      [
        {
          enrollmentId: "e1",
          studentId: "s1",
          studentCode: "STD-1",
          name: "Ayesha",
          rollNumber: 1,
        },
      ],
    );

    expect(combined[0].marks).toHaveLength(1);
    expect(combined[0].marks[0].obtainedMarks).toBe(84);
    expect(combined[0].marks[0].fullMarks).toBe(100);
  });
});
