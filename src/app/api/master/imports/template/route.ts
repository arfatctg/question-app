import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { buildTemplateCsv } from "@/lib/imports/spreadsheet";
import { PERMISSIONS } from "@/lib/permissions";
import { canMaster } from "@/lib/session";

export async function GET() {
  const session = await auth();
  if (!canMaster(session, PERMISSIONS.questionImport)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return new NextResponse(buildTemplateCsv(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="question-import-template.csv"',
      "Cache-Control": "no-store",
    },
  });
}
