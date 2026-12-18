import { NextResponse } from "next/server";
import { formatDateWithDay } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import { renderHtmlPdf } from "@/lib/pdf/render";
import { PERMISSIONS } from "@/lib/permissions";
import { computeClassResults, type MarkInput } from "@/lib/results";
import { can, requireTenant } from "@/lib/tenant";

function esc(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrapHtml(title: string, body: string) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    @page { size: A4; margin: 10mm; }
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
        slots: {
          where: classId ? { classId } : undefined,
          orderBy: { subject: { name: "asc" } },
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
            studentName: "শিক্ষার্থীর নাম",
            rollNumber: "রোল নম্বর",
            className: "শ্রেণি",
            subject: "বিষয়",
            date: "তারিখ",
            time: "সময়",
            classTeacher: "শ্রেণি শিক্ষক",
            principal: "অধ্যক্ষ / প্রধান শিক্ষক",
          }
        : {
            admitCard: "Admit Card",
            studentName: "Student name",
            rollNumber: "Roll number",
            className: "Class",
            subject: "Subject",
            date: "Date",
            time: "Time",
            classTeacher: "Class Teacher",
            principal: "Controller / Principal",
          };
    const admitNum = (v: string | number) =>
      admitLang === "bn" ? toBengaliDigits(v) : String(v);
    const admitInstName =
      admitLang === "bn"
        ? institution.nameBn || institution.name
        : institution.name;
    const admitExamName =
      admitLang === "bn" ? exam.nameBn || exam.name : exam.name;

    const routineMap = new Map<
      string,
      { subjectName: string; examDate: string; examTime: string }
    >();
    for (const s of exam.slots) {
      if (!routineMap.has(s.subjectId) && (s.examDate || s.examTime)) {
        routineMap.set(s.subjectId, {
          subjectName:
            admitLang === "bn"
              ? s.subject.nameBn || s.subject.name
              : s.subject.name,
          examDate: s.examDate
            ? admitNum(formatDateWithDay(admitLang, s.examDate))
            : "—",
          examTime: s.examTime ? admitNum(s.examTime) : "—",
        });
      }
    }
    const routine = Array.from(routineMap.values());
    const watermarkHtml = institution.logoUrl
      ? `<div class="watermark"><img src="${esc(institution.logoUrl)}" alt="" /></div>`
      : `<div class="watermark"><span>${esc(admitInstName)}</span></div>`;

    const cards = enrollments
      .map((e) => {
        const routineRows = routine
          .map(
            (r) =>
              `<tr><td>${esc(r.subjectName)}</td><td>${esc(r.examDate)}</td><td>${esc(r.examTime)}</td></tr>`,
          )
          .join("");
        return `
        <div class="admit-card">
          ${watermarkHtml}
          <div class="card-inner">
            <div class="header center">
              <p class="inst-name">${esc(admitInstName)}</p>
              ${institution.address ? `<p class="inst-addr">${esc(institution.address)}</p>` : ""}
              <span class="badge">${esc(admitLabels.admitCard)} — ${esc(admitExamName)} (${esc(admitNum(academicYear))})</span>
            </div>
            <div class="meta">
              <div style="grid-column: span 2"><strong>${esc(admitLabels.studentName)}:</strong> ${esc(admitLang === "bn" ? e.student.nameBn || e.student.name : e.student.name)}</div>
              <div><strong>${esc(admitLabels.className)}:</strong> ${esc(admitLang === "bn" ? e.class.nameBn || e.class.name : e.class.name)}${e.section ? ` (${esc(e.section)})` : ""}</div>
              <div><strong>${esc(admitLabels.rollNumber)}:</strong> ${esc(admitNum(e.rollNumber))}</div>
            </div>
            ${
              routine.length > 0
                ? `<table>
                    <thead><tr><th>${esc(admitLabels.subject)}</th><th>${esc(admitLabels.date)}</th><th>${esc(admitLabels.time)}</th></tr></thead>
                    <tbody>${routineRows}</tbody>
                   </table>`
                : ""
            }
            <div class="sigs">
              <span class="sig">${esc(admitLabels.classTeacher)}</span>
              <span class="sig">${esc(institution.principalName || admitLabels.principal)}</span>
            </div>
          </div>
        </div>`;
      })
      .join("");

    html = wrapHtml(t("Admit cards"), `<div class="grid-2">${cards}</div>`);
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
      const cards = summaries
        .map((s) => {
          const subjectRows = s.subjects
            .map(
              (sub) => `
              <tr>
                <td>${esc(sub.subjectNameBn || sub.subjectName)}${sub.isOptional ? ` (${esc(t("Optional"))})` : ""}</td>
                <td class="tc">${esc(num(sub.fullMarks))}</td>
                <td class="tc">${sub.cqMarks != null ? esc(num(sub.cqMarks)) : "—"}</td>
                <td class="tc">${sub.mcqMarks != null ? esc(num(sub.mcqMarks)) : "—"}</td>
                <td class="tc">${sub.practicalMarks != null ? esc(num(sub.practicalMarks)) : "—"}</td>
                <td class="tc"><strong>${sub.isAbsent ? esc(t("Absent")) : esc(num(sub.obtainedMarks))}</strong></td>
                <td class="tc"><strong>${esc(sub.grade)}</strong></td>
                <td class="tc">${esc(num(sub.gpa.toFixed(2)))}</td>
              </tr>`,
            )
            .join("");

          return `
          <div class="result-card">
            <div class="header center">
              <p class="inst-name">${esc(instName)}</p>
              ${institution.address ? `<p class="inst-addr">${esc(institution.address)}</p>` : ""}
              <p style="margin: 4px 0; font-weight: 600;">${esc(exam.name)} (${esc(num(academicYear))})</p>
              <span class="badge">${esc(t("Academic Transcript / Result Card"))}</span>
            </div>
            <div class="meta" style="grid-template-columns: repeat(3, 1fr);">
              <div><strong>${esc(t("Student name"))}:</strong> ${esc(s.nameBn || s.name)}</div>
              <div><strong>${esc(t("Class"))}:</strong> ${esc(className)}${s.section ? ` (${esc(s.section)})` : ""}</div>
              <div><strong>${esc(t("Roll number"))}:</strong> ${esc(num(s.rollNumber))}</div>
              <div><strong>${esc(t("Student ID"))}:</strong> ${esc(num(s.studentCode))}</div>
              <div><strong>${esc(t("Merit Position"))}:</strong> ${s.meritPosition != null ? esc(num(s.meritPosition)) : "—"}</div>
              <div><strong>${esc(t("Status"))}:</strong> ${esc(s.passed ? t("Passed") : t("Failed"))}</div>
            </div>
            <table>
              <thead>
                <tr>
                  <th>${esc(t("Subject"))}</th>
                  <th class="tc">${esc(t("Full marks"))}</th>
                  <th class="tc">${esc(t("CQ"))}</th>
                  <th class="tc">${esc(t("MCQ marks"))}</th>
                  <th class="tc">${esc(t("Practical"))}</th>
                  <th class="tc">${esc(t("Obtained"))}</th>
                  <th class="tc">${esc(t("Grade"))}</th>
                  <th class="tc">${esc(t("GPA"))}</th>
                </tr>
              </thead>
              <tbody>
                ${subjectRows}
                <tr style="background:#f5f5f5; font-weight:700;">
                  <td>${esc(t("Total Marks"))}</td>
                  <td class="tc">${esc(num(s.totalFullMarks))}</td>
                  <td colspan="3"></td>
                  <td class="tc">${esc(num(s.totalObtained))}</td>
                  <td class="tc">${esc(s.grade)}</td>
                  <td class="tc">${esc(num(s.gpa.toFixed(2)))}</td>
                </tr>
              </tbody>
            </table>
            <div class="sigs" style="margin-top: 36px;">
              <span class="sig">${esc(t("Class Teacher"))}</span>
              <span class="sig">${esc(t("Guardian Signature"))}</span>
              <span class="sig">${esc(institution.principalName || t("Controller / Principal"))}</span>
            </div>
          </div>`;
        })
        .join("");

      html = wrapHtml(t("Result cards"), cards);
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
