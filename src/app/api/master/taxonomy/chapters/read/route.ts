import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { imageCapability, loadAiConfig } from "@/lib/ai/provider";
import { readChapterList } from "@/lib/ai/taxonomy-import";
import { recordAudit } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { PERMISSIONS } from "@/lib/permissions";
import { canMaster } from "@/lib/session";
import { isPageImage, MAX_UPLOAD_BYTES } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reads a photograph of a contents page into chapters; nothing is saved here. */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id || !canMaster(session, PERMISSIONS.taxonomyManage)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Choose a photo of the contents page." },
      { status: 400 },
    );
  }

  const limitMb = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: `The image must be ${limitMb} MB or smaller.` },
      { status: 413 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = file.type.trim().toLowerCase();
  if (!isPageImage(mimeType, bytes)) {
    return NextResponse.json(
      { error: "That file is not a PNG, JPEG or WebP image." },
      { status: 415 },
    );
  }

  const loaded = await loadAiConfig();
  if (!loaded.ok) {
    return NextResponse.json({ error: loaded.error }, { status: 400 });
  }

  if ((await imageCapability(loaded.config)) !== "image") {
    return NextResponse.json(
      {
        error:
          "The configured AI model cannot read images. Choose a vision model in AI settings, or paste the chapter list as JSON.",
      },
      { status: 400 },
    );
  }

  const result = await readChapterList({
    bytes,
    mimeType,
    fileName: file.name || "contents.jpg",
  });
  if (!result.ok) {
    logger.warn("taxonomy.chapters.read_failed", { error: result.error });
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  await recordAudit({
    action: "taxonomy.chapters_extracted",
    entityType: "Taxonomy",
    actorId: session.user.id,
    metadata: {
      chapters: result.chapters.length,
      lessons: result.chapters.reduce(
        (total, chapter) => total + chapter.lessons.length,
        0,
      ),
      model: result.model,
      tokensUsed: result.tokensUsed,
    },
  });

  return NextResponse.json({ chapters: result.chapters });
}
