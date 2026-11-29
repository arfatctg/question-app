import { placeImages, stripImageMarkers } from "@/lib/ai/image-capture";
import type { RawDraft } from "@/lib/ai/extract";
import { cropImage } from "@/lib/books/render";
import { db } from "@/lib/db";
import { storeUpload } from "@/lib/storage";

type PageImage = { bytes: Uint8Array; mimeType: string };
type Owner = { institutionId: string | null; uploadedById: string };

async function storeCrop(
    bytes: Uint8Array,
    owner: Owner,
): Promise<string | null> {
    const file = new File([new Uint8Array(bytes).buffer], "crop.png", {
        type: "image/png",
    });
    const stored = await storeUpload(file, "questions");
    if (!stored.ok) return null;

    try {
        await db.mediaAsset.create({
            data: {
                institutionId: owner.institutionId,
                uploadedById: owner.uploadedById,
                key: stored.file.key,
                url: stored.file.url,
                mimeType: stored.file.mimeType,
                size: stored.file.size,
                checksum: stored.file.checksum,
            },
        });
    } catch {
        return null;
    }

    return stored.file.url;
}

/**
 * Cuts every box the model reported out of the page it read, stores each crop as
 * question media and puts its `<img>` where the marker sat in the stem. A crop
 * that fails only loses that picture; the page's questions still come back.
 */
export async function applyExtractedImages(
    drafts: RawDraft[],
    page: PageImage,
    owner: Owner,
): Promise<{ drafts: RawDraft[]; added: number; failed: number }> {
    let added = 0;
    let failed = 0;

    const result: RawDraft[] = [];
    for (const draft of drafts) {
        const { images, ...rest } = draft;
        if (!images?.length) {
            result.push(
                rest.stem.includes("[[")
                    ? { ...rest, stem: stripImageMarkers(rest.stem) }
                    : rest,
            );
            continue;
        }

        const placed: { ref: string; url: string }[] = [];
        for (const image of images) {
            try {
                const png = await cropImage(page.bytes, image.box);
                const url = await storeCrop(png, owner);
                if (url) {
                    placed.push({ ref: image.ref, url });
                    added += 1;
                } else {
                    failed += 1;
                }
            } catch {
                failed += 1;
            }
        }

        result.push({ ...rest, stem: placeImages(rest.stem, placed) });
    }

    return { drafts: result, added, failed };
}
