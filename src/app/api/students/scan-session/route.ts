import crypto from "node:crypto";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { PERMISSIONS } from "@/lib/permissions";
import { resolveBaseUrl } from "@/lib/request-url";
import { createScanSessionToken } from "@/lib/student-scan";
import { can, requireTenant } from "@/lib/tenant";

export async function POST() {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.studentManage) &&
    !can(tenant, PERMISSIONS.examUpdate) &&
    !can(tenant, PERMISSIONS.questionCreate) &&
    !can(tenant, PERMISSIONS.paperCreate)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sessionId = crypto.randomBytes(10).toString("hex");
  const token = createScanSessionToken(sessionId, tenant.institution.id);
  const origin = await resolveBaseUrl();
  const captureUrl = `${origin}/capture/${sessionId}?token=${encodeURIComponent(token)}`;
  const qrDataUrl = await QRCode.toDataURL(captureUrl, {
    width: 240,
    margin: 1,
  });

  return NextResponse.json({
    sessionId,
    token,
    captureUrl,
    qrDataUrl,
  });
}
