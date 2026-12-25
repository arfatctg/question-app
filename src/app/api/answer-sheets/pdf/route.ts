import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseAnswerSheetData } from "@/lib/ai/answer-sheet";
import { renderMathInHtml } from "@/lib/math";
import { renderHtmlPdf } from "@/lib/pdf/render";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireTenant } from "@/lib/tenant";

function esc(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function nl2br(value: string | null | undefined): string {
  return renderMathInHtml(esc(value)).replace(/\n/g, "<br />");
}

export async function POST(request: Request) {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.paperView) &&
    !can(tenant, PERMISSIONS.paperExport) &&
    !can(tenant, PERMISSIONS.paperCreate)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const showQuestions =
    Boolean(
      body &&
        typeof body === "object" &&
        "showQuestions" in body &&
        (body as { showQuestions?: unknown }).showQuestions === true,
    );

  const sheet = parseAnswerSheetData(
    body && typeof body === "object" && "sheet" in body
      ? (body as { sheet: unknown }).sheet
      : body,
  );
  if (!sheet || sheet.items.length === 0) {
    return NextResponse.json(
      { error: "Answer sheet has no items to export" },
      { status: 400 },
    );
  }

  const inst = await db.institution.findUnique({
    where: { id: tenant.institution.id },
    select: { name: true, address: true, brandColor: true },
  });
  const instName = inst?.name ?? tenant.institution.name;
  const instAddr = inst?.address ?? null;
  const brandColor =
    inst?.brandColor && /^#[0-9a-fA-F]{6}$/.test(inst.brandColor)
      ? inst.brandColor
      : "#276500";
  let lastSection = "";
  const itemsHtml = sheet.items
    .map((item) => {
      const sectionChanged = Boolean(item.section && item.section !== lastSection);
      if (item.section) lastSection = item.section;

      const sectionBanner = sectionChanged
        ? `<div class="section-banner">${esc(item.section)}</div>`
        : "";

      const subHtml =
        item.subAnswers && item.subAnswers.length > 0
          ? `<div class="sub-list">
              ${item.subAnswers
                .map(
                  (sub) => `
                ${
                  showQuestions && sub.question
                    ? `<div class="sub-question">(${esc(sub.label)}) ${nl2br(sub.question)}</div>`
                    : ""
                }
                <div class="sub-row">
                  <span class="sub-label">(${esc(sub.label)})</span>
                  <div class="sub-body">${nl2br(sub.answer)}</div>
                  ${sub.marks != null ? `<span class="sub-marks">[${esc(String(sub.marks))}]</span>` : ""}
                </div>`,
                )
                .join("")}
            </div>`
          : "";

      const mainAnswerHtml = item.answer
        ? `<div class="main-answer">${nl2br(item.answer)}</div>`
        : "";

      const questionHtml =
        showQuestions && (item.questionText || item.questionSummary)
          ? `<div class="question-box">${nl2br(item.questionText || item.questionSummary)}</div>`
          : "";

      const explanationHtml = item.explanation
        ? `<div class="explanation"><strong>Note:</strong> ${nl2br(item.explanation)}</div>`
        : "";

      return `
        ${sectionBanner}
        <div class="item-card">
          <div class="item-head">
            <div class="item-num-wrap">
              <span class="item-num">${esc(item.number)}.</span>
              ${item.questionSummary ? `<span class="item-summary">${esc(item.questionSummary)}</span>` : ""}
            </div>
            <div class="item-meta">
              ${item.questionType ? `<span class="badge">${esc(item.questionType)}</span>` : ""}
              ${item.marks != null ? `<span class="marks">${esc(String(item.marks))}</span>` : ""}
            </div>
          </div>
          ${questionHtml}
          ${mainAnswerHtml}
          ${subHtml}
          ${explanationHtml}
        </div>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Noto Sans Bengali", "Hind Siliguri", Arial, sans-serif;
      color: #111827;
      margin: 0;
      padding: 0;
      font-size: 11.5px;
      line-height: 1.55;
    }
    .header {
      text-align: center;
      border-bottom: 2px solid ${brandColor};
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .inst-name {
      font-size: 17px;
      font-weight: 700;
      color: ${brandColor};
      margin: 0;
    }
    .inst-addr {
      font-size: 10.5px;
      color: #4b5563;
      margin: 2px 0 4px;
    }
    .sheet-title {
      font-size: 14px;
      font-weight: 700;
      margin: 4px 0 2px;
      color: #0f172a;
    }
    .sheet-sub {
      font-size: 11px;
      color: #374151;
      margin: 0;
    }
    .section-banner {
      background: #f1f5f9;
      border-left: 3px solid ${brandColor};
      padding: 4px 8px;
      font-weight: 700;
      font-size: 12px;
      margin: 12px 0 6px;
      break-after: avoid;
    }
    .item-card {
      border-bottom: 1px solid #e5e7eb;
      padding: 7px 0 9px;
      break-inside: avoid;
    }
    .item-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 4px;
    }
    .item-num-wrap {
      display: flex;
      gap: 6px;
      align-items: baseline;
      flex: 1;
    }
    .item-num {
      font-weight: 700;
      color: ${brandColor};
      white-space: nowrap;
    }
    .item-summary {
      font-size: 11px;
      color: #4b5563;
      font-weight: 600;
    }
    .question-box {
      margin: 4px 0 6px 16px;
      padding: 6px 9px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      font-size: 11px;
      color: #334155;
    }
    .sub-question {
      margin: 4px 0 2px;
      padding: 3px 7px;
      background: #f8fafc;
      border-radius: 4px;
      font-size: 10.5px;
      font-weight: 600;
      color: #475569;
    }
    .math-expr {
      font-variant-numeric: lining-nums;
    }
    .math-frac {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      vertical-align: middle;
      font-size: 0.88em;
      line-height: 1.15;
      margin: 0 2px;
    }
    .math-frac-num {
      display: block;
      padding: 0 3px 1px;
      border-bottom: 1px solid currentColor;
    }
    .math-frac-den {
      display: block;
      padding: 1px 3px 0;
    }
    .math-sqrt {
      display: inline-flex;
      align-items: baseline;
      vertical-align: baseline;
      margin: 0 1px;
    }
    .math-sqrt-idx {
      font-size: 0.65em;
      margin-right: -1px;
    }
    .math-sqrt-rad {
      font-weight: 500;
      margin-right: 1px;
    }
    .math-sqrt-body {
      display: inline-block;
      border-top: 1px solid currentColor;
      padding: 0 2px;
      line-height: 1.15;
    }
    .item-meta {
      display: flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .badge {
      font-size: 9.5px;
      padding: 1px 6px;
      border-radius: 4px;
      background: ${brandColor}18;
      color: ${brandColor};
      font-weight: 600;
    }
    .marks {
      font-size: 10.5px;
      font-weight: 700;
      color: #111827;
    }
    .main-answer {
      padding-left: 16px;
      color: #111827;
      font-weight: 500;
    }
    .sub-list {
      padding-left: 16px;
      margin-top: 4px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .sub-row {
      display: flex;
      align-items: flex-start;
      gap: 6px;
    }
    .sub-label {
      font-weight: 700;
      color: ${brandColor};
      white-space: nowrap;
    }
    .sub-body {
      flex: 1;
    }
    .sub-marks {
      font-size: 10px;
      color: #6b7280;
      white-space: nowrap;
    }
    .explanation {
      margin-top: 4px;
      padding-left: 16px;
      font-size: 10.5px;
      color: #4b5563;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1 class="inst-name">${esc(instName)}</h1>
    ${instAddr ? `<p class="inst-addr">${esc(instAddr)}</p>` : ""}
    <div class="sheet-title">${esc(sheet.title)} — Answer Sheet</div>
    <p class="sheet-sub">
      ${[sheet.subtitle, sheet.totalMarks != null ? `Total Marks: ${sheet.totalMarks}` : null]
        .filter(Boolean)
        .map((v) => esc(v))
        .join(" · ")}
    </p>
  </div>
  ${itemsHtml}
</body>
</html>`;

  const pdfBytes = await renderHtmlPdf(html);
  const safeName =
    sheet.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "answer-sheet";

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeName}-answer-sheet.pdf"`,
    },
  });
}
