import { NextResponse } from "next/server";
import {
  deleteScanPhoto,
  listScanPhotos,
  readScanPhotoBytes,
  saveScanPhoto,
  verifyScanSessionToken,
} from "@/lib/student-scan";

export async function GET(
  request: Request,
  context: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await context.params;
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const verified = verifyScanSessionToken(sessionId, token);
  if (!verified.ok) {
    return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
  }

  const fileParam = url.searchParams.get("file");
  if (fileParam) {
    const file = await readScanPhotoBytes(sessionId, fileParam);
    if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: { "Content-Type": file.mimeType, "Cache-Control": "no-store" },
    });
  }

  const files = await listScanPhotos(sessionId);
  return NextResponse.json({
    photos: files.map((name) => ({
      name,
      url: `/api/students/scan-session/${sessionId}?token=${encodeURIComponent(token)}&file=${encodeURIComponent(name)}`,
    })),
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await context.params;
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const verified = verifyScanSessionToken(sessionId, token);
  if (!verified.ok) {
    return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
  }

  const formData = await request.formData();
  const files = formData
    .getAll("files")
    .concat(formData.getAll("file"))
    .filter((entry): entry is File => entry instanceof File && entry.size > 0);

  if (files.length === 0) {
    return NextResponse.json({ error: "No photos provided" }, { status: 400 });
  }

  const saved: string[] = [];
  for (const file of files.slice(0, 20)) {
    const name = await saveScanPhoto(sessionId, file);
    saved.push(name);
  }

  return NextResponse.json({ ok: true, saved });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await context.params;
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const verified = verifyScanSessionToken(sessionId, token);
  if (!verified.ok) {
    return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
  }

  const fileParam = url.searchParams.get("file");
  if (!fileParam) {
    return NextResponse.json({ error: "Missing file" }, { status: 400 });
  }

  await deleteScanPhoto(sessionId, fileParam);
  return NextResponse.json({ ok: true });
}
