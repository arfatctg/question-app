import {
    groupRowImages,
    imageEnhanceModel,
    IMAGE_ENHANCE_PROMPT,
    placeImages,
    stripImageMarkers,
} from "@/lib/ai/image-capture";
import type { RawDraft } from "@/lib/ai/extract";
import type { AiConfig } from "@/lib/ai/provider";
import { callProvider, loadAiConfig } from "@/lib/ai/provider";
import { cropImage } from "@/lib/books/render";
import { db } from "@/lib/db";
import { storeUpload } from "@/lib/storage";

type PageImage = { bytes: Uint8Array; mimeType: string };
type Owner = { institutionId: string | null; uploadedById: string };
type Enhancer = { config: AiConfig; model: string };

/** Question media accepts these; anything else the model draws is skipped. */
const CROP_TYPES: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
};

const MAX_CROP_BYTES = 10 * 1024 * 1024;

async function storeCrop(
    bytes: Uint8Array,
    mimeType: string,
    owner: Owner,
): Promise<string | null> {
    const extension = CROP_TYPES[mimeType];
    if (!extension) return null;

    const file = new File([new Uint8Array(bytes).buffer], `crop.${extension}`, {
        type: mimeType,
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

/** The provider that can redraw a crop, read once per page. */
async function findEnhancer(): Promise<Enhancer | null> {
    const loaded = await loadAiConfig();
    if (!loaded.ok) return null;
    const model = imageEnhanceModel(loaded.config.provider);
    return model ? { config: loaded.config, model } : null;
}

/**
 * Redraws a crop so the picture reads as a clean diagram rather than a square of
 * photographed paper. Any failure returns null, and the plain crop is stored.
 */
async function enhanceCrop(
    enhancer: Enhancer,
    crop: Uint8Array,
): Promise<PageImage | null> {
    try {
        const call = await callProvider(enhancer.config, {
            model: enhancer.model,
            prompt: IMAGE_ENHANCE_PROMPT,
            attachment: { bytes: crop, mimeType: "image/png", fileName: "crop.png" },
            jsonMode: false,
            imageOutput: true,
        });
        if (!call.ok) return null;

        const image = call.images?.[0];
        if (!image || image.bytes.length > MAX_CROP_BYTES) return null;

        const mimeType = image.mimeType.split(";")[0].trim().toLowerCase();
        return CROP_TYPES[mimeType] ? { bytes: image.bytes, mimeType } : null;
    } catch {
        return null;
    }
}

/**
 * Cuts every picture the model reported out of the page it read, stores each
 * crop as question media and puts its `<img>` where the marker sat in the stem.
 * Pictures printed side by side are cut as one landscape crop placed at the
 * first marker, so they read as a single picture. A crop that fails only loses
 * that picture; the page's questions still come back.
 */
export async function applyExtractedImages(
    drafts: RawDraft[],
    page: PageImage,
    owner: Owner,
): Promise<{ drafts: RawDraft[]; added: number; failed: number }> {
    let added = 0;
    let failed = 0;
    let enhancer: Promise<Enhancer | null> | null = null;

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
        for (const group of groupRowImages(images)) {
            try {
                const crop = await cropImage(page.bytes, group.box);
                const enhancerNow = await (enhancer ??= findEnhancer());
                const enhanced = enhancerNow
                    ? await enhanceCrop(enhancerNow, crop)
                    : null;
                const url = await storeCrop(
                    enhanced?.bytes ?? crop,
                    enhanced?.mimeType ?? "image/png",
                    owner,
                );
                if (url) {
                    // The rest of the row's markers are dropped by placeImages.
                    placed.push({ ref: group.refs[0], url });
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
