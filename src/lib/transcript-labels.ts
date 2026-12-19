export type TranscriptLang = "bn" | "en";

export const TRANSCRIPT_LABELS: Record<
  TranscriptLang,
  {
    transcript: string;
    studentName: string;
    fatherName: string;
    motherName: string;
    studentId: string;
    className: string;
    section: string;
    rollNo: string;
    sl: string;
    subject: string;
    fullMarks: string;
    cq: string;
    mcq: string;
    practical: string;
    total: string;
    highest: string;
    letterGrade: string;
    gradePoint: string;
    gpa: string;
    totalMarks: string;
    gpaWithout4th: string;
    result: string;
    merit: string;
    passed: string;
    failed: string;
    absent: string;
    optionalBadge: string;
    remarks: string;
    marksPct: string;
    classTeacher: string;
    guardian: string;
    principal: string;
    highestNote: string;
  }
> = {
  bn: {
    transcript: "একাডেমিক ট্রান্সক্রিপ্ট",
    studentName: "শিক্ষার্থীর নাম",
    fatherName: "পিতার নাম",
    motherName: "মাতার নাম",
    studentId: "শিক্ষার্থী আইডি",
    className: "শ্রেণি",
    section: "শাখা",
    rollNo: "রোল নং",
    sl: "ক্রম",
    subject: "বিষয়",
    fullMarks: "পূর্ণমান",
    cq: "CQ / লিখিত",
    mcq: "MCQ",
    practical: "ব্যবহারিক",
    total: "মোট",
    highest: "সর্বোচ্চ নম্বর",
    letterGrade: "লেটার গ্রেড",
    gradePoint: "গ্রেড পয়েন্ট",
    gpa: "জিপিএ",
    totalMarks: "মোট নম্বর",
    gpaWithout4th: "৪র্থ বিষয় ছাড়া জিপিএ",
    result: "ফলাফল",
    merit: "মেধাস্থান",
    passed: "উত্তীর্ণ",
    failed: "অকৃতকার্য",
    absent: "অনুপস্থিত",
    optionalBadge: "৪র্থ বিষয়",
    remarks: "মন্তব্য",
    marksPct: "নম্বর (%)",
    classTeacher: "শ্রেণি শিক্ষক",
    guardian: "অভিভাবক",
    principal: "প্রতিষ্ঠান প্রধান",
    highestNote: "সর্বোচ্চ নম্বর: এই পরীক্ষায় শ্রেণির সর্বোচ্চ নম্বর।",
  },
  en: {
    transcript: "ACADEMIC TRANSCRIPT",
    studentName: "Student Name",
    fatherName: "Father's Name",
    motherName: "Mother's Name",
    studentId: "Student ID",
    className: "Class",
    section: "Section",
    rollNo: "Roll No",
    sl: "SL",
    subject: "Subject",
    fullMarks: "Full",
    cq: "CQ / Written",
    mcq: "MCQ",
    practical: "Practical",
    total: "Total",
    highest: "Highest",
    letterGrade: "Letter Grade",
    gradePoint: "Grade Point",
    gpa: "GPA",
    totalMarks: "Total Marks",
    gpaWithout4th: "GPA (without 4th)",
    result: "Result",
    merit: "Merit Position",
    passed: "Passed",
    failed: "Failed",
    absent: "Absent",
    optionalBadge: "4th Subject",
    remarks: "Remarks",
    marksPct: "Marks (%)",
    classTeacher: "Class Teacher",
    guardian: "Guardian",
    principal: "Head of Institution",
    highestNote: "Highest marks: highest obtained in this class for this exam.",
  },
};
