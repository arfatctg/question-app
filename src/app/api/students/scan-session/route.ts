import crypto from "node:crypto";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { PERMISSIONS } from "@/lib/permissions";
import { createScanSessionToken } from "@/lib/student-scan";
import { can, requireTenant } from "@/lib/tenant";

export async function POST(request: Request) {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.studentManage) &&
    !can(tenant, PERMISSIONS.examUpdate)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sessionId = crypto.randomBytes(10).toString("hex");
  const token = createScanSessionToken(sessionId, tenant.institution.id);
  const origin = new URL(request.url).origin;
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
