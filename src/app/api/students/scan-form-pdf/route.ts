import { NextResponse } from "next/server";
import { renderHtmlPdf } from "@/lib/pdf/render";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireTenant } from "@/lib/tenant";

export async function GET() {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.studentView) &&
    !can(tenant, PERMISSIONS.studentManage)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rowsHtml = Array.from({ length: 10 }, () => `
    <tr class="row-top">
      <td>রোল:</td>
      <td>বাংলা:</td>
      <td>বাংলা:</td>
      <td>মাতা:</td>
      <td>অভিভাবক:</td>
      <td>ঠিকানা:</td>
    </tr>
    <tr class="row-bottom">
      <td>জন্ম:</td>
      <td>Eng:</td>
      <td>Eng:</td>
      <td>Eng:</td>
      <td>রক্ত:</td>
      <td>ফোন:</td>
    </tr>
  `).join("");

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: A4 landscape; margin: 10mm 11mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Noto Sans Bengali", "Hind Siliguri", Arial, sans-serif;
      color: #111827;
      margin: 0;
      padding: 0;
      font-size: 10.5px;
    }
    .top-bar {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      border-bottom: 2.5px solid #163254;
      padding-bottom: 6px;
      margin-bottom: 10px;
    }
    .title {
      font-size: 17px;
      font-weight: 700;
      color: #163254;
      margin: 0;
    }
    .meta {
      font-size: 10.5px;
      color: #1f2937;
      display: flex;
      gap: 18px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    thead th {
      background: #163254;
      color: #ffffff;
      font-weight: 700;
      text-align: left;
      padding: 7px 8px;
      border: 1.5px solid #163254;
      font-size: 10.5px;
      line-height: 1.35;
    }
    tbody td {
      padding: 7px 8px;
      height: 28px;
      vertical-align: middle;
      color: #1f2937;
      font-size: 10px;
      border-left: 1.5px solid #163254;
      border-right: 1.5px solid #163254;
    }
    tr.row-top td {
      border-top: 1.5px solid #163254;
      border-bottom: 1px dashed #9ca3af;
    }
    tr.row-bottom td {
      border-bottom: 1.5px solid #163254;
    }
  </style>
</head>
<body>
  <div class="top-bar">
    <h1 class="title">শিক্ষার্থীর তথ্য সংগ্রহ ফরম</h1>
    <div class="meta">
      <span>তারিখ: _______________</span>
      <span>পৃষ্ঠা নং: ________</span>
    </div>
  </div>
  <table>
    <colgroup>
      <col style="width: 13%;" />
      <col style="width: 21%;" />
      <col style="width: 21%;" />
      <col style="width: 16%;" />
      <col style="width: 12%;" />
      <col style="width: 17%;" />
    </colgroup>
    <thead>
      <tr>
        <th>রোল নম্বর /<br/>জন্ম তারিখ</th>
        <th>শিক্ষার্থীর নাম (বাংলা) /<br/>শিক্ষার্থীর নাম (English)</th>
        <th>পিতার নাম (বাংলা) /<br/>পিতার নাম (English)</th>
        <th>মাতার নাম /<br/>মাতার নাম (English)</th>
        <th>অভিভাবকের নাম /<br/>রক্তের গ্রুপ</th>
        <th>ঠিকানা /<br/>ফোন নম্বর</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;

  const pdfBytes = await renderHtmlPdf(html);
  return new NextResponse(Buffer.from(pdfBytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        'attachment; filename="student-collection-form.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
