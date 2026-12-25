import { NextResponse } from "next/server";
import { auth } from "@/auth";
import {
  detectSafeSupportFileType,
  sanitizeDisplayFileName,
  storeSupportAttachment,
  SUPPORT_ALLOWED_MIME_TYPES,
  SUPPORT_MAX_FILE_BYTES,
} from "@/lib/support-uploads";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const isStaff = Boolean(
    session.user.isPlatformAdmin || session.user.platformAccess,
  );
  const scopeFolder = isStaff ? "staff" : `user-${session.user.id}`;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid upload payload." },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }

  if (file.size <= 0) {
    return NextResponse.json(
      { error: "Uploaded file is empty." },
      { status: 400 },
    );
  }

  if (file.size > SUPPORT_MAX_FILE_BYTES) {
    return NextResponse.json(
      { error: "File exceeds the 5 MB size limit." },
      { status: 400 },
    );
  }

  // Reject obviously disallowed declared MIME types early (if provided),
  // then strictly verify magic bytes below.
  if (file.type && !SUPPORT_ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return NextResponse.json(
      { error: "Only PNG, JPEG, WebP, GIF images and PDF files are allowed." },
      { status: 400 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const verified = detectSafeSupportFileType(bytes);
  if (!verified) {
    return NextResponse.json(
      {
        error:
          "File verification failed. Only valid PNG, JPEG, WebP, GIF images and PDF documents are permitted.",
      },
      { status: 400 },
    );
  }

  const url = await storeSupportAttachment(
    scopeFolder,
    bytes,
    verified.extension,
  );

  return NextResponse.json({
    url,
    fileName: sanitizeDisplayFileName(file.name),
    mimeType: verified.mimeType,
    sizeBytes: bytes.byteLength,
  });
}
