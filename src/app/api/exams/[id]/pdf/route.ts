import { NextResponse } from "next/server";
import { formatDateWithDay } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import { renderHtmlPdf } from "@/lib/pdf/render";
import { PERMISSIONS } from "@/lib/permissions";
import {
  computeClassResults,
  computeHighestBySubject,
  parseGpaScale,
  type MarkInput,
} from "@/lib/results";
import { TRANSCRIPT_LABELS } from "@/lib/transcript-labels";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";
import { can, requireTenant } from "@/lib/tenant";

function esc(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrapHtml(
  title: string,
  body: string,
  pageCss = "@page { size: A4; margin: 10mm; }",
) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    ${pageCss}
    body {
      font-family: "Noto Sans Bengali", "SolaimanLipi", "Segoe UI", Arial, sans-serif;
      color: #000;
      margin: 0;
      padding: 0;
      font-size: 12px;
      line-height: 1.4;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .admit-card {
      position: relative;
      border: 1.5px solid #000;
      padding: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
      overflow: hidden;
      background: #fff;
    }
    .watermark {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 0;
      opacity: 0.1;
    }
    .watermark img { max-width: 110px; max-height: 110px; object-fit: contain; }
    .watermark span {
      transform: rotate(-12deg);
      font-size: 20px;
      font-weight: 700;
      text-align: center;
    }
    .card-inner { position: relative; z-index: 1; }
    .center { text-align: center; }
    .header { border-bottom: 1px solid #444; padding-bottom: 6px; margin-bottom: 8px; }
    .inst-name { font-size: 15px; font-weight: 700; margin: 0; }
    .inst-addr { font-size: 10px; color: #444; margin: 2px 0 0; }
    .badge {
      display: inline-block;
      margin-top: 4px;
      border: 1px solid #000;
      padding: 2px 8px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 10px; font-size: 11px; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    th, td { border: 1px solid #333; padding: 3px 5px; }
    th { background: #f3f3f3; font-weight: 700; text-align: left; }
    .tc { text-align: center; }
    .sigs { display: flex; justify-content: space-between; margin-top: 24px; font-size: 10px; }
    .sig { border-top: 1px solid #000; padding: 2px 10px 0; }
    .result-card {
      border: 1.5px solid #000;
      padding: 18px;
      break-after: page;
      page-break-after: always;
    }
    .result-card:last-child { break-after: auto; page-break-after: auto; }
  </style>
</head>
<body>${body}</body>
</html>`;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.resultView) && !can(tenant, PERMISSIONS.examView)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") === "admit-cards" ? "admit-cards" : "results";
  const classId = url.searchParams.get("classId") ?? "";
  const section = url.searchParams.get("section") ?? "";
  const view = url.searchParams.get("view") === "merit" ? "merit" : "cards";
  const enrollmentId = url.searchParams.get("enrollmentId") ?? "";
  const admitLang = url.searchParams.get("lang") === "en" ? "en" : "bn";
  const showPhoto = url.searchParams.get("showPhoto") !== "0";
  const showSubjects = url.searchParams.get("showSubjects") !== "0";
  const showCode = url.searchParams.get("showCode") !== "0";
  const admitLayout =
    url.searchParams.get("layout") === "1-portrait"
      ? "1-portrait"
      : "2-landscape";
  const resultLayout =
    url.searchParams.get("layout") === "2-landscape"
      ? "2-landscape"
      : "1-portrait";

  const [t, locale, institution, exam] = await Promise.all([
    getT(),
    getLocale(),
    db.institution.findUnique({
      where: { id: tenant.institution.id },
      select: {
        name: true,
        nameBn: true,
        address: true,
        principalName: true,
        logoUrl: true,
      },
    }),
    db.exam.findFirst({
      where: { id, institutionId: tenant.institution.id, deletedAt: null },
      select: {
        id: true,
        name: true,
        nameBn: true,
        academicYear: true,
        separatePass: true,
        passMarkPercent: true,
        gpaScale: true,
        slots: {
          where: classId ? { classId } : undefined,
          orderBy: [{ subject: { order: "asc" } }, { subject: { name: "asc" } }],
          select: {
            subjectId: true,
            examDate: true,
            examTime: true,
            class: { select: { name: true, nameBn: true } },
            subject: { select: { name: true, nameBn: true } },
          },
        },
      },
    }),
  ]);

  if (!exam || !institution) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const academicYear = exam.academicYear || String(new Date().getFullYear());
  const num = (v: string | number) => (locale === "bn" ? toBengaliDigits(v) : String(v));
  const instName = institution.nameBn || institution.name;

  const enrollments = await db.studentEnrollment.findMany({
    where: {
      institutionId: tenant.institution.id,
      academicYear,
      ...(classId ? { classId } : {}),
      ...(section ? { section } : {}),
      ...(enrollmentId ? { id: enrollmentId } : {}),
      student: {
        deletedAt: null,
        ...(kind === "admit-cards" ? { status: "ACTIVE" } : {}),
      },
    },
    orderBy: [{ section: "asc" }, { rollNumber: "asc" }],
    select: {
      id: true,
      section: true,
      rollNumber: true,
      class: { select: { name: true, nameBn: true } },
      student: {
        select: {
          id: true,
          studentCode: true,
          name: true,
          nameBn: true,
          guardianName: true,
          fatherName: true,
          motherName: true,
          photoUrl: true,
        },
      },
      marks: {
        where: { examId: exam.id },
        orderBy: { subject: { name: "asc" } },
        select: {
          subjectId: true,
          cqMarks: true,
          mcqMarks: true,
          practicalMarks: true,
          cqFullMarks: true,
          mcqFullMarks: true,
          obtainedMarks: true,
          fullMarks: true,
          isOptional: true,
          isAbsent: true,
          subject: { select: { name: true, nameBn: true } },
        },
      },
    },
  });

  let html = "";
  let fileName = `${exam.name}-${kind}.pdf`;

  if (kind === "admit-cards") {
    const admitLabels =
      admitLang === "bn"
        ? {
            admitCard: "প্রবেশপত্র",
            photo: "ছবি",
            studentName: "শিক্ষার্থীর নাম",
            fatherName: "পিতার নাম",
            className: "শ্রেণি",
            section: "শাখা",
            rollNumber: "রোল",
            studentId: "আইডি",
            examSubjects: "পরীক্ষার বিষয়",
            countUnit: "টি",
            instructionsTitle: "পরীক্ষার্থীর জন্য নির্দেশনা",
            instructions: [
              "পরীক্ষা শুরুর অন্তত ১৫ মিনিট আগে হলে আসতে হবে।",
              "প্রতিটি পরীক্ষায় এই প্রবেশপত্র সাথে আনতে হবে।",
              "মোবাইল ফোন বা কোনো লেখা কাগজ সাথে আনা যাবে না।",
              "অসদুপায় অবলম্বন করলে পরীক্ষা বাতিল হবে।",
            ],
            classTeacher: "শ্রেণি শিক্ষক",
            principal: "প্রতিষ্ঠান প্রধান",
          }
        : {
            admitCard: "Admit Card",
            photo: "Photo",
            studentName: "Student Name",
            fatherName: "Father's Name",
            className: "Class",
            section: "Section",
            rollNumber: "Roll",
            studentId: "ID",
            examSubjects: "Exam Subjects",
            countUnit: "",
            instructionsTitle: "Instructions for Examinee",
            instructions: [
              "Arrive at the exam hall at least 15 minutes before start.",
              "Bring this admit card to every examination.",
              "Mobile phones or written papers are strictly prohibited.",
              "Any unfair means will result in cancellation of the exam.",
            ],
            classTeacher: "Class Teacher",
            principal: "Head of Institution",
          };
    const admitNum = (v: string | number) =>
      admitLang === "bn" ? toBengaliDigits(v) : String(v);
    const admitInstName =
      admitLang === "bn"
        ? institution.nameBn || institution.name
        : institution.name;
    const admitExamName =
      admitLang === "bn" ? exam.nameBn || exam.name : exam.name;

    const ownerClassId = classId
      ? await curriculumOwnerClassId(classId)
      : "";
    const classSubjects = ownerClassId
      ? await db.classSubject.findMany({
          where: { classId: ownerClassId },
          select: { subjectId: true, subjectCode: true },
        })
      : [];
    const codeBySubject = new Map(
      classSubjects.map((cs) => [cs.subjectId, cs.subjectCode]),
    );

    const routineMap = new Map<
      string,
      {
        subjectName: string;
        subjectCode: string | null;
        rawDate: string;
        rawTime: string;
        examDate: string;
        examTime: string;
      }
    >();
    for (const s of exam.slots) {
      if (!routineMap.has(s.subjectId)) {
        const rawDate = s.examDate ? s.examDate.toISOString().slice(0, 10) : "";
        const rawTime = s.examTime ?? "";
        routineMap.set(s.subjectId, {
          subjectName:
            admitLang === "bn"
              ? s.subject.nameBn || s.subject.name
              : s.subject.name,
          subjectCode: codeBySubject.get(s.subjectId) ?? null,
          rawDate,
          rawTime,
          examDate: s.examDate
            ? admitNum(formatDateWithDay(admitLang, s.examDate))
            : "",
          examTime: s.examTime ? admitNum(s.examTime) : "",
        });
      }
    }
    const rawRoutine = Array.from(routineMap.values());
    const hasDates = rawRoutine.some((r) => Boolean(r.rawDate || r.rawTime));
    const routine = hasDates
      ? [...rawRoutine].sort((a, b) => {
          if (a.rawDate && !b.rawDate) return -1;
          if (!a.rawDate && b.rawDate) return 1;
          if (a.rawDate !== b.rawDate) return a.rawDate.localeCompare(b.rawDate);
          if (a.rawTime && !b.rawTime) return -1;
          if (!a.rawTime && b.rawTime) return 1;
          return a.rawTime.localeCompare(b.rawTime);
        })
      : rawRoutine;
    const compact = admitLayout === "2-landscape";
    const watermarkHtml = institution.logoUrl
      ? `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:0.08;pointer-events:none;z-index:20;"><img src="${esc(institution.logoUrl)}" style="width:${compact ? "170px" : "250px"};height:${compact ? "170px" : "250px"};object-fit:contain;filter:grayscale(100%);" alt="" /></div>`
      : `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:0.08;pointer-events:none;z-index:20;"><span style="transform:rotate(-12deg);font-size:${compact ? "28px" : "44px"};font-weight:700;text-align:center;">${esc(admitInstName)}</span></div>`;

    const cards = enrollments
      .map((e) => {
        const sName =
          admitLang === "bn" ? e.student.nameBn || e.student.name : e.student.name;
        const cName =
          admitLang === "bn" ? e.class.nameBn || e.class.name : e.class.name;
        const hasPhoto = Boolean(showPhoto && e.student.photoUrl);
        const subjectsHtml =
          showSubjects && routine.length > 0
            ? `<div style="margin-top:8px;border:1px solid #d4d4d4;border-radius:4px;padding:6px 8px;">
                <div style="font-weight:700;font-size:${compact ? "9.5px" : "11px"};margin-bottom:4px;">${esc(admitLabels.examSubjects)} — ${esc(admitNum(routine.length))}${esc(admitLabels.countUnit)}</div>
                <div style="column-count:${compact ? 2 : 3};column-gap:14px;font-size:${compact ? "8.5px" : "10px"};line-height:1.4;">
                  ${routine
                    .map((r, idx) => {
                      const dt = [r.examDate, r.examTime].filter(Boolean).join(", ");
                      const codeHtml =
                        showCode && r.subjectCode
                          ? ` <span style="color:#555;font-size:8px;">${esc(admitNum(r.subjectCode))}</span>`
                          : "";
                      return `<div style="break-inside:avoid;padding:1px 0;"><strong>${esc(admitNum(idx + 1))}. ${esc(r.subjectName)}</strong>${codeHtml}${dt ? ` <span style="color:#555;font-size:7.5px;">(${esc(dt)})</span>` : ""}</div>`;
                    })
                    .join("")}
                </div>
              </div>`
            : "";

        const instructionsHtml = `<div style="margin-top:8px;font-size:${compact ? "8.5px" : "10px"};line-height:1.4;color:#404040;">
          <div style="font-weight:700;color:#171717;margin-bottom:2px;">${esc(admitLabels.instructionsTitle)}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 10px;">
            ${admitLabels.instructions.map((inst, idx) => `<div>${esc(admitNum(idx + 1))}. ${esc(inst)}</div>`).join("")}
          </div>
        </div>`;

        return `
        <div style="border:2px solid #7b7d5e;padding:3px;background:#fff;${compact ? "break-inside:avoid;page-break-inside:avoid;" : "page-break-after:always;"}">
          <div style="position:relative;overflow:hidden;border:1px solid #c9cbb4;padding:${compact ? "10px" : "16px"};font-size:${compact ? "10px" : "11.5px"};">
            ${watermarkHtml}
            <div style="position:relative;text-align:center;padding-bottom:8px;">
              ${institution.logoUrl ? `<img src="${esc(institution.logoUrl)}" style="position:absolute;top:0;left:0;width:${compact ? "42px" : "54px"};height:${compact ? "42px" : "54px"};object-fit:contain;" alt="" />` : ""}
              ${
                hasPhoto
                  ? `<div style="position:absolute;top:0;right:0;width:${compact ? "46px" : "56px"};height:${compact ? "54px" : "66px"};border:1px solid #d4d4d4;border-radius:4px;background:#fafafa;overflow:hidden;"><img src="${esc(e.student.photoUrl!)}" style="width:100%;height:100%;object-fit:cover;" alt="" /></div>`
                  : ""
              }
              <div style="${institution.logoUrl || hasPhoto ? `padding:0 ${compact ? "52px" : "64px"};` : ""}">
                <div style="font-size:${compact ? "13px" : "17px"};font-weight:700;line-height:1.2;">${esc(admitInstName)}</div>
                ${institution.address ? `<div style="font-size:${compact ? "8.5px" : "10px"};color:#555;">${esc(institution.address)}</div>` : ""}
                <div style="font-size:${compact ? "9.5px" : "11px"};font-weight:600;margin-top:2px;">${esc(admitExamName)} — ${esc(admitNum(academicYear))}</div>
              </div>
              <div style="display:inline-block;margin-top:6px;background:#1e293b;color:#fff;border-radius:4px;padding:2px 18px;font-size:${compact ? "10px" : "11.5px"};font-weight:700;">${esc(admitLabels.admitCard)}</div>
            </div>

            <table style="font-size:${compact ? "9.5px" : "11px"};">
              <tbody>
                <tr>
                  <td style="background:#fafafa;font-weight:600;width:22%;">${esc(admitLabels.studentName)}</td>
                  <td colspan="3"><strong>${esc(sName)}</strong></td>
                </tr>
                <tr>
                  <td style="background:#fafafa;font-weight:600;">${esc(admitLabels.fatherName)}</td>
                  <td colspan="3">${esc(e.student.fatherName || e.student.guardianName || "—")}</td>
                </tr>
                <tr>
                  <td style="background:#fafafa;font-weight:600;">${esc(admitLabels.className)}</td>
                  <td style="width:33%;">${esc(cName)}</td>
                  <td style="background:#fafafa;font-weight:600;width:18%;">${esc(admitLabels.section)}</td>
                  <td style="width:27%;">${esc(e.section || "—")}</td>
                </tr>
                <tr>
                  <td style="background:#fafafa;font-weight:600;">${esc(admitLabels.rollNumber)}</td>
                  <td><strong>${esc(admitNum(e.rollNumber))}</strong></td>
                  <td style="background:#fafafa;font-weight:600;">${esc(admitLabels.studentId)}</td>
                  <td style="font-family:monospace;">${esc(admitNum(e.student.studentCode))}</td>
                </tr>
              </tbody>
            </table>

            ${subjectsHtml}
            ${instructionsHtml}

            <div class="sigs" style="margin-top:${compact ? "24px" : "36px"};font-size:${compact ? "9px" : "10.5px"};">
              <span class="sig">${esc(admitLabels.classTeacher)}</span>
              <span class="sig">${esc(institution.principalName || admitLabels.principal)}</span>
            </div>
          </div>
        </div>`;
      })
      .join("");

    html = wrapHtml(
      t("Admit cards"),
      compact ? `<div class="grid-2">${cards}</div>` : cards,
      compact
        ? "@page { size: A4 landscape; margin: 7mm; }"
        : "@page { size: A4 portrait; margin: 8mm; }",
    );
    fileName = `${exam.name}-admit-cards.pdf`;
  } else {
    const summaries = computeClassResults(
      enrollments.map((e) => {
        const marks: MarkInput[] = e.marks.map((m) => ({
          subjectId: m.subjectId,
          subjectName: m.subject.name,
          subjectNameBn: m.subject.nameBn,
          cqMarks: m.cqMarks,
          mcqMarks: m.mcqMarks,
          practicalMarks: m.practicalMarks,
          cqFullMarks: m.cqFullMarks,
          mcqFullMarks: m.mcqFullMarks,
          obtainedMarks: m.obtainedMarks,
          fullMarks: m.fullMarks,
          isOptional: m.isOptional,
          isAbsent: m.isAbsent,
        }));
        return {
          enrollmentId: e.id,
          studentId: e.student.id,
          studentCode: e.student.studentCode,
          name: e.student.name,
          nameBn: e.student.nameBn,
          section: e.section,
          rollNumber: e.rollNumber,
          marks,
        };
      }),
      {
        separatePass: exam.separatePass,
        passMarkPercent: exam.passMarkPercent,
        gpaScale: parseGpaScale(exam.gpaScale),
      },
    );

    const className =
      enrollments[0]?.class.nameBn || enrollments[0]?.class.name || "";

    if (view === "merit") {
      const ordered = [...summaries].sort((a, b) => {
        if (a.passed !== b.passed) return a.passed ? -1 : 1;
        if (a.meritPosition != null && b.meritPosition != null) {
          return a.meritPosition - b.meritPosition;
        }
        return b.totalObtained - a.totalObtained;
      });
      const rows = ordered
        .map(
          (s) => `
          <tr>
            <td class="tc"><strong>${s.meritPosition != null ? esc(num(s.meritPosition)) : "—"}</strong></td>
            <td class="tc">${esc(num(s.rollNumber))}${s.section ? ` (${esc(s.section)})` : ""}</td>
            <td>${esc(s.nameBn || s.name)}</td>
            <td class="tc">${esc(num(s.totalObtained))} / ${esc(num(s.totalFullMarks))} (${esc(num(s.percentage))}%)</td>
            <td class="tc"><strong>${esc(num(s.gpa.toFixed(2)))}</strong></td>
            <td class="tc">${esc(s.grade)}</td>
            <td class="tc">${esc(s.passed ? t("Passed") : t("Failed"))}</td>
          </tr>`,
        )
        .join("");

      html = wrapHtml(
        t("Merit"),
        `
        <div class="header center">
          <p class="inst-name">${esc(instName)}</p>
          <p>${esc(exam.name)} (${esc(num(academicYear))}) — ${esc(className)}</p>
        </div>
        <table>
          <thead>
            <tr>
              <th class="tc">${esc(t("Merit"))}</th>
              <th class="tc">${esc(t("Roll"))}</th>
              <th>${esc(t("Student name"))}</th>
              <th class="tc">${esc(t("Total Marks"))}</th>
              <th class="tc">${esc(t("GPA"))}</th>
              <th class="tc">${esc(t("Grade"))}</th>
              <th class="tc">${esc(t("Status"))}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>`,
      );
      fileName = `${exam.name}-merit-list.pdf`;
    } else {
      const L = TRANSCRIPT_LABELS[admitLang];
      const tn = (v: string | number) =>
        admitLang === "bn" ? toBengaliDigits(v) : String(v);
      const tInstName =
        admitLang === "bn"
          ? institution.nameBn || institution.name
          : institution.name;
      const tExamTitle =
        admitLang === "bn" ? exam.nameBn || exam.name : exam.name;
      const tClassName =
        admitLang === "bn"
          ? enrollments[0]?.class.nameBn || enrollments[0]?.class.name || ""
          : enrollments[0]?.class.name || "";
      const scale = parseGpaScale(exam.gpaScale);
      const highestBySubject = computeHighestBySubject(summaries);
      const compact = resultLayout === "2-landscape";
      const extraMap = new Map(
        enrollments.map((e) => [
          e.student.id,
          { fatherName: e.student.fatherName, motherName: e.student.motherName },
        ]),
      );

      const cards = summaries
        .map((s) => {
          const extra = extraMap.get(s.studentId);
          const sName = admitLang === "bn" ? s.nameBn || s.name : s.name;
          const remarkLine =
            admitLang === "bn"
              ? s.passed
                ? `জিপিএ ${tn(s.gpa.toFixed(2))} (${s.grade}) পেয়ে উত্তীর্ণ${s.meritPosition != null ? `, মেধাস্থান ${tn(s.meritPosition)}` : ""}।`
                : `${tn(s.failedSubjects)}টি বিষয়ে অকৃতকার্য।`
              : s.passed
                ? `Passed with GPA ${s.gpa.toFixed(2)} (${s.grade})${s.meritPosition != null ? `, Merit #${s.meritPosition}` : ""}.`
                : `Failed in ${s.failedSubjects} subject(s).`;

          const subjectRows = s.subjects
            .map((sub, idx) => {
              const highest = highestBySubject[sub.subjectId];
              const subName =
                admitLang === "bn"
                  ? sub.subjectNameBn || sub.subjectName
                  : sub.subjectName;
              return `
              <tr>
                <td class="tc">${esc(tn(idx + 1))}</td>
                <td>${esc(subName)}${sub.isOptional ? ` <span style="border:1px solid #bbb;background:#f5f5f5;padding:0 3px;font-size:8px;">${esc(L.optionalBadge)}</span>` : ""}</td>
                <td class="tc">${esc(tn(sub.fullMarks))}</td>
                <td class="tc">${sub.cqMarks != null ? esc(tn(sub.cqMarks)) : "—"}</td>
                <td class="tc">${sub.mcqMarks != null ? esc(tn(sub.mcqMarks)) : "—"}</td>
                <td class="tc">${sub.practicalMarks != null ? esc(tn(sub.practicalMarks)) : "—"}</td>
                <td class="tc"><strong>${sub.isAbsent ? esc(L.absent) : esc(tn(sub.obtainedMarks))}</strong></td>
                <td class="tc">${highest !== undefined ? esc(tn(highest)) : "—"}</td>
                <td class="tc" style="${sub.passed ? "" : "color:#b91c1c;"}"><strong>${esc(sub.grade)}</strong></td>
                <td class="tc">${esc(tn(sub.gpa.toFixed(2)))}</td>
                ${idx === 0 ? `<td rowspan="${s.subjects.length}" class="tc" style="background:#fafafa;font-weight:700;font-size:${compact ? "11px" : "14px"};"><div>${esc(tn(s.gpa.toFixed(2)))}</div><div style="font-size:${compact ? "9px" : "11px"};${s.passed ? "" : "color:#b91c1c;"}">${esc(s.grade)}</div></td>` : ""}
              </tr>`;
            })
            .join("");

          const scaleHeaders = scale
            .map((b, i) => {
              const max = i === 0 ? 100 : Math.max(b.minPct, scale[i - 1].minPct - 1);
              return `<td class="tc">${esc(tn(b.minPct))}–${esc(tn(max))}</td>`;
            })
            .join("");
          const scaleGrades = scale.map((b) => `<td class="tc"><strong>${esc(b.grade)}</strong></td>`).join("");
          const scaleGpas = scale.map((b) => `<td class="tc">${esc(tn(b.gpa.toFixed(2)))}</td>`).join("");

          return `
          <div style="border:2px solid #7b7d5e;padding:3px;background:#fff;${compact ? "break-inside:avoid;page-break-inside:avoid;" : "page-break-after:always;"}">
            <div style="position:relative;overflow:hidden;border:1px solid #c9cbb4;padding:${compact ? "8px" : "14px"};font-size:${compact ? "9px" : "11px"};">
              <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:0.08;pointer-events:none;z-index:20;">
                ${institution.logoUrl ? `<img src="${esc(institution.logoUrl)}" style="width:${compact ? "175px" : "300px"};height:${compact ? "175px" : "300px"};object-fit:contain;filter:grayscale(100%);" />` : `<span style="transform:rotate(-12deg);font-size:${compact ? "28px" : "46px"};font-weight:700;text-align:center;">${esc(tInstName)}</span>`}
              </div>
              <div class="center" style="border-bottom:2px double #999;padding-bottom:6px;margin-bottom:8px;">
                <div style="display:flex;align-items:center;justify-content:center;gap:10px;">
                  ${institution.logoUrl ? `<img src="${esc(institution.logoUrl)}" style="width:${compact ? "30px" : "42px"};height:${compact ? "30px" : "42px"};object-fit:contain;" />` : ""}
                  <div>
                    <div style="font-size:${compact ? "13px" : "17px"};font-weight:700;">${esc(tInstName)}</div>
                    ${institution.address ? `<div style="font-size:${compact ? "8.5px" : "10px"};color:#555;">${esc(institution.address)}</div>` : ""}
                  </div>
                </div>
                <div style="display:inline-block;margin-top:6px;background:#262626;color:#fff;border-radius:999px;padding:2px 12px;font-size:${compact ? "9px" : "11px"};font-weight:600;">${esc(L.transcript)}</div>
                <div style="margin-top:4px;font-weight:600;font-size:${compact ? "9.5px" : "11px"};">${esc(tExamTitle)} · ${esc(tn(academicYear))}</div>
              </div>

              <table style="margin-bottom:8px;font-size:${compact ? "8.5px" : "10.5px"};">
                <tbody>
                  <tr>
                    <td style="background:#fafafa;font-weight:600;width:18%;">${esc(L.studentName)}</td>
                    <td style="width:34%;"><strong>${esc(sName)}</strong></td>
                    <td style="background:#fafafa;font-weight:600;width:18%;">${esc(L.studentId)}</td>
                    <td style="width:30%;font-family:monospace;">${esc(tn(s.studentCode))}</td>
                  </tr>
                  <tr>
                    <td style="background:#fafafa;font-weight:600;">${esc(L.fatherName)}</td>
                    <td>${esc(extra?.fatherName || "—")}</td>
                    <td style="background:#fafafa;font-weight:600;">${esc(L.className)}</td>
                    <td>${esc(tClassName)}</td>
                  </tr>
                  <tr>
                    <td style="background:#fafafa;font-weight:600;">${esc(L.motherName)}</td>
                    <td>${esc(extra?.motherName || "—")}</td>
                    <td style="background:#fafafa;font-weight:600;">${esc(L.section)} / ${esc(L.rollNo)}</td>
                    <td><strong>${s.section ? `${esc(s.section)} · ` : ""}${esc(tn(s.rollNumber))}</strong></td>
                  </tr>
                </tbody>
              </table>

              <div style="margin-top:8px;">
                <table style="position:relative;z-index:1;font-size:${compact ? "8px" : "10.5px"};">
                  <thead>
                    <tr>
                      <th class="tc">${esc(L.sl)}</th>
                      <th>${esc(L.subject)}</th>
                      <th class="tc">${esc(L.fullMarks)}</th>
                      <th class="tc">${esc(L.cq)}</th>
                      <th class="tc">${esc(L.mcq)}</th>
                      <th class="tc">${esc(L.practical)}</th>
                      <th class="tc">${esc(L.total)}</th>
                      <th class="tc">${esc(L.highest)}</th>
                      <th class="tc">${esc(L.letterGrade)}</th>
                      <th class="tc">${esc(L.gradePoint)}</th>
                      <th class="tc">${esc(L.gpa)}</th>
                    </tr>
                  </thead>
                  <tbody>${subjectRows}</tbody>
                </table>
              </div>

              <div style="display:grid;grid-template-columns:repeat(6,1fr);border:1px solid #333;background:#fafafa;text-align:center;margin-top:8px;font-size:${compact ? "8px" : "10px"};">
                <div style="border-right:1px solid #333;padding:4px;"><div style="color:#666;font-size:8px;">${esc(L.totalMarks)}</div><strong>${esc(tn(s.totalObtained))} / ${esc(tn(s.totalFullMarks))}</strong></div>
                <div style="border-right:1px solid #333;padding:4px;"><div style="color:#666;font-size:8px;">${esc(L.gpa)}</div><strong>${esc(tn(s.gpa.toFixed(2)))}</strong></div>
                <div style="border-right:1px solid #333;padding:4px;"><div style="color:#666;font-size:8px;">${esc(L.letterGrade)}</div><strong>${esc(s.grade)}</strong></div>
                <div style="border-right:1px solid #333;padding:4px;"><div style="color:#666;font-size:8px;">${esc(L.gpaWithout4th)}</div><strong>${esc(tn(s.gpaWithoutOptional.toFixed(2)))}</strong></div>
                <div style="border-right:1px solid #333;padding:4px;"><div style="color:#666;font-size:8px;">${esc(L.result)}</div><strong style="color:${s.passed ? "#15803d" : "#b91c1c"};">${esc(s.passed ? L.passed : L.failed)}</strong></div>
                <div style="padding:4px;"><div style="color:#666;font-size:8px;">${esc(L.merit)}</div><strong>${s.meritPosition != null ? esc(tn(s.meritPosition)) : "—"}</strong></div>
              </div>

              <div style="display:grid;grid-template-columns:${compact ? "1fr" : "1fr 1.2fr"};gap:8px;margin-top:8px;">
                <div style="border:1px solid #999;padding:6px;font-size:${compact ? "8.5px" : "10px"};">
                  <div style="font-weight:700;">${esc(L.remarks)}</div>
                  <div style="margin-top:2px;">${esc(remarkLine)}</div>
                  <div style="margin-top:3px;font-size:8px;color:#666;">${esc(L.highestNote)}</div>
                </div>
                <table style="font-size:${compact ? "7.5px" : "9px"};">
                  <tbody>
                    <tr><th style="text-align:left;">${esc(L.marksPct)}</th>${scaleHeaders}</tr>
                    <tr><th style="text-align:left;">${esc(L.letterGrade)}</th>${scaleGrades}</tr>
                    <tr><th style="text-align:left;">${esc(L.gradePoint)}</th>${scaleGpas}</tr>
                  </tbody>
                </table>
              </div>

              <div class="sigs" style="margin-top:${compact ? "22px" : "34px"};font-size:${compact ? "8.5px" : "10px"};">
                <span style="border-top:1px solid #444;padding:2px 10px;">${esc(L.classTeacher)}</span>
                <span style="border-top:1px solid #444;padding:2px 10px;">${esc(L.guardian)}</span>
                <span style="border-top:1px solid #444;padding:2px 10px;">${esc(institution.principalName || L.principal)}</span>
              </div>
            </div>
          </div>`;
        })
        .join("");

      html = wrapHtml(
        t("Result cards"),
        compact ? `<div class="grid-2">${cards}</div>` : cards,
        compact
          ? "@page { size: A4 landscape; margin: 6mm; }"
          : "@page { size: A4 portrait; margin: 8mm; }",
      );
      fileName = `${exam.name}-result-cards.pdf`;
    }
  }

  const pdfBytes = await renderHtmlPdf(html);
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "-");

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeName}"`,
    },
  });
}
