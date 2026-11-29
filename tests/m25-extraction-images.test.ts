import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  groupRowImages,
  IMAGE_CAPTURE_PROMPT,
  IMAGE_ENHANCE_PROMPT,
  imageCaptureModel,
  imageEnhanceModel,
  placeImages,
  readDraftImages,
} from "@/lib/ai/image-capture";
import { extractQuestions, readDrafts, type RawDraft } from "@/lib/ai/extract";
import { db } from "@/lib/db";
import { applyExtractedImages } from "@/lib/extraction-images";

vi.mock("@/lib/ai/provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/provider")>();
  return {
    ...actual,
    loadAiConfig: vi.fn(async () => ({
      ok: true,
      config: { provider: "openrouter", model: "google/gemini-2.5-flash" },
    })),
    callProvider: vi.fn(async () => ({
      ok: true,
      text: '{"questions":[]}',
      tokensUsed: 7,
    })),
  };
});

import { callProvider } from "@/lib/ai/provider";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const createdUserIds: string[] = [];

afterAll(async () => {
  for (const id of createdUserIds) {
    const assets = await db.mediaAsset.findMany({
      where: { uploadedById: id },
      select: { key: true },
    });
    for (const asset of assets) {
      await rm(path.join(process.cwd(), "public", ...asset.key.split("/")), {
        force: true,
      }).catch(() => {});
    }
    await db.mediaAsset.deleteMany({ where: { uploadedById: id } });
    await db.user.delete({ where: { id } }).catch(() => {});
  }
});

function promptOf(index: number) {
  const call = vi.mocked(callProvider);
  const request = call.mock.calls[index][1] as {
    prompt: string;
    model?: string;
    imageOutput?: boolean;
  };
  return request;
}

describe("imageCaptureModel", () => {
  it("maps the provider to its Sonnet model", () => {
    expect(imageCaptureModel("openrouter")).toBe("google/gemini-3.1-flash-image");
    expect(imageCaptureModel(" Anthropic ")).toBe("claude-sonnet-4-6");
  });

  it("returns null for a provider without an override", () => {
    expect(imageCaptureModel("openai")).toBeNull();
    expect(imageCaptureModel("deepseek")).toBeNull();
  });
});

describe("imageEnhanceModel", () => {
  it("maps OpenRouter to the image model and other providers to nothing", () => {
    expect(imageEnhanceModel("openrouter")).toBe("google/gemini-3.1-flash-image");
    expect(imageEnhanceModel("anthropic")).toBeNull();
    expect(imageEnhanceModel("openai")).toBeNull();
  });
});

describe("extractQuestions picture capture", () => {
  it("keeps the default request when capture is off", async () => {
    vi.mocked(callProvider).mockClear();
    const result = await extractQuestions({
      bytes: Buffer.from([1, 2, 3]),
      mimeType: "image/png",
      fileName: "page.png",
    });

    const request = promptOf(0);
    expect(request.prompt).not.toContain("[[IMG1]]");
    expect(request).not.toHaveProperty("model");
    expect(result.ok && result.model).toBe("google/gemini-2.5-flash");
  });

  it("adds the marker prompt and switches model when capture is on", async () => {
    vi.mocked(callProvider).mockClear();
    const result = await extractQuestions(
      { bytes: Buffer.from([1, 2, 3]), mimeType: "image/png", fileName: "page.png" },
      { captureImages: true },
    );

    const request = promptOf(0);
    expect(request.prompt).toContain(IMAGE_CAPTURE_PROMPT.trim());
    expect(request.model).toBe("google/gemini-3.1-flash-image");
    expect(result.ok && result.model).toBe("google/gemini-3.1-flash-image");
  });
});

describe("readDraftImages", () => {
  it("reads object and array boxes", () => {
    const images = readDraftImages([
      { ref: "img1", box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } },
      { ref: "IMG2", box: [0.5, 0.5, 0.25, 0.25] },
    ]);
    expect(images).toEqual([
      { ref: "1", box: [0.1, 0.2, 0.4, 0.6] },
      { ref: "2", box: [0.5, 0.5, 0.75, 0.75] },
    ]);
  });

  it("reads 0–100 percentages and clamps to the page", () => {
    expect(readDraftImages([{ ref: "1", box: { x: 25, y: 25, w: 50, h: 50 } }])).toEqual([
      { ref: "1", box: [0.25, 0.25, 0.75, 0.75] },
    ]);
    expect(readDraftImages([{ ref: "1", box: { x: 0.8, y: 0.8, w: 0.5, h: 0.5 } }])).toEqual([
      { ref: "1", box: [0.8, 0.8, 1, 1] },
    ]);
  });

  it("drops degenerate and malformed boxes and caps at four", () => {
    expect(readDraftImages([{ ref: "1", box: { x: 0.1, y: 0.1, w: 0.01, h: 0.5 } }])).toEqual([]);
    expect(readDraftImages([{ ref: "1", box: "wide" }, null, 3])).toEqual([]);
    const many = Array.from({ length: 7 }, (_, index) => ({
      ref: String(index + 1),
      box: { x: 0, y: 0, w: 0.5, h: 0.5 },
    }));
    expect(readDraftImages(many)).toHaveLength(4);
  });
});

describe("groupRowImages", () => {
  it("joins pictures printed side by side into one landscape box", () => {
    expect(
      groupRowImages([
        { ref: "1", box: [0.1, 0.2, 0.4, 0.6] },
        { ref: "2", box: [0.5, 0.2, 0.9, 0.6] },
      ]),
    ).toEqual([{ refs: ["1", "2"], box: [0.1, 0.2, 0.9, 0.6] }]);
  });

  it("keeps stacked or distant pictures separate", () => {
    expect(
      groupRowImages([
        { ref: "1", box: [0.1, 0.1, 0.4, 0.3] },
        { ref: "2", box: [0.1, 0.6, 0.4, 0.8] },
      ]),
    ).toHaveLength(2);
    expect(
      groupRowImages([
        { ref: "1", box: [0.05, 0.2, 0.2, 0.5] },
        { ref: "2", box: [0.6, 0.2, 0.9, 0.5] },
      ]),
    ).toHaveLength(2);
  });
});

describe("placeImages", () => {
  const image = (ref: string, url: string) => ({ ref, url });

  it("keeps the picture where its marker sits", () => {
    expect(
      placeImages(
        "<p>[[IMG1]] Read the diagram.</p><p>Answer: [[IMG2]]</p>",
        [image("1", "/uploads/questions/a.png"), image("2", "/uploads/questions/b.png")],
      ),
    ).toBe(
      '<p><img src="/uploads/questions/a.png" alt=""> Read the diagram.</p><p>Answer: <img src="/uploads/questions/b.png" alt=""></p>',
    );
  });

  it("prepends a picture whose marker is missing and removes stray markers", () => {
    expect(
      placeImages("<p>Text [[IMG9]] end</p>", [image("1", "/uploads/questions/a.png")]),
    ).toBe('<img src="/uploads/questions/a.png" alt=""><p>Text  end</p>');
  });
});

describe("readDrafts regression", () => {
  it("yields the same draft when the reply has no images", () => {
    const drafts = readDrafts(
      '{"questions":[{"type":"MCQ","language":"EN","stem":"Two plus two?","options":["1","2","3","4"],"correctIndex":3}]}',
    );
    expect(drafts).toHaveLength(1);
    expect(drafts?.[0]).not.toHaveProperty("images");
    expect(drafts?.[0].stem).toBe("Two plus two?");
  });

  it("keeps valid boxes on a draft that has them", () => {
    const drafts = readDrafts(
      '{"questions":[{"type":"CQ","language":"BN","stem":"[[IMG1]] প্রশ্ন","parts":[],"marks":5,"images":[{"ref":"IMG1","box":{"x":0.2,"y":0.1,"w":0.6,"h":0.3}}]}]}',
    );
    expect(drafts?.[0].images).toEqual([{ ref: "1", box: [0.2, 0.1, 0.8, 0.4] }]);
  });
});

function draftWithImage(stem: string): RawDraft {
  return {
    type: "CQ",
    language: "EN",
    stem,
    options: [],
    correctIndex: 0,
    explanation: "",
    parts: [],
    marks: 5,
    source: "",
    images: [{ ref: "1", box: [0.25, 0.25, 0.75, 0.75] }],
  };
}

describe("applyExtractedImages", () => {
  it("drops a picture that cannot be cropped without failing the page", async () => {
    const result = await applyExtractedImages(
      [draftWithImage("<p>Before [[IMG1]] after</p>")],
      { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" },
      { institutionId: null, uploadedById: "missing-user" },
    );
    expect(result.added).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.drafts[0].stem).not.toContain("[[");
  });

  it("crops, stores and places a picture", async () => {
    let canvas: typeof import("@napi-rs/canvas");
    try {
      canvas = await import("@napi-rs/canvas");
    } catch {
      return;
    }

    const user = await db.user.create({
      data: { name: `M25 Crop ${suffix}`, email: `m25-crop-${suffix}@example.test` },
      select: { id: true },
    });
    createdUserIds.push(user.id);

    const source = canvas.createCanvas(40, 40);
    const context = source.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 40, 40);
    context.fillStyle = "#1a73e8";
    context.fillRect(10, 10, 20, 20);
    const bytes = new Uint8Array(source.toBuffer("image/png"));

    const result = await applyExtractedImages(
      [draftWithImage("<p>Before [[IMG1]] after</p>")],
      { bytes, mimeType: "image/png" },
      { institutionId: null, uploadedById: user.id },
    );

    expect(result.added).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.drafts[0].images).toBeUndefined();
    const match = result.drafts[0].stem.match(
      /^<p>Before <img src="(\/uploads\/questions\/[^"]+)" alt=""> after<\/p>$/,
    );
    expect(match).not.toBeNull();

    const asset = await db.mediaAsset.findFirst({
      where: { uploadedById: user.id, url: match![1] },
      select: { mimeType: true, key: true },
    });
    expect(asset?.mimeType).toBe("image/png");

    const cropped = await canvas.loadImage(
      path.join(process.cwd(), "public", ...asset!.key.split("/")),
    );
    expect([cropped.width, cropped.height]).toEqual([20, 20]);
  });

  it("stores the redrawn picture when the model returns one", async () => {
    let canvas: typeof import("@napi-rs/canvas");
    try {
      canvas = await import("@napi-rs/canvas");
    } catch {
      return;
    }

    const user = await db.user.create({
      data: {
        name: `M25 Enhance ${suffix}`,
        email: `m25-enhance-${suffix}@example.test`,
      },
      select: { id: true },
    });
    createdUserIds.push(user.id);

    const source = canvas.createCanvas(40, 40);
    const context = source.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 40, 40);
    context.fillStyle = "#1a73e8";
    context.fillRect(10, 10, 20, 20);

    const redrawn = canvas.createCanvas(30, 30);
    const redrawnContext = redrawn.getContext("2d");
    redrawnContext.fillStyle = "#ffffff";
    redrawnContext.fillRect(0, 0, 30, 30);
    const redrawnBytes = new Uint8Array(redrawn.toBuffer("image/png"));

    vi.mocked(callProvider).mockClear();
    vi.mocked(callProvider).mockImplementationOnce(async () => ({
      ok: true,
      text: "",
      tokensUsed: 9,
      images: [{ bytes: redrawnBytes, mimeType: "image/png" }],
    }));

    const result = await applyExtractedImages(
      [draftWithImage("<p>Before [[IMG1]] after</p>")],
      {
        bytes: new Uint8Array(source.toBuffer("image/png")),
        mimeType: "image/png",
      },
      { institutionId: null, uploadedById: user.id },
    );

    expect(result.added).toBe(1);
    const request = promptOf(0);
    expect(request.prompt).toBe(IMAGE_ENHANCE_PROMPT);
    expect(request.imageOutput).toBe(true);
    expect(request.model).toBe("google/gemini-3.1-flash-image");

    const match = result.drafts[0].stem.match(
      /<img src="(\/uploads\/questions\/[^"]+)"/,
    );
    expect(match).not.toBeNull();

    const asset = await db.mediaAsset.findFirst({
      where: { uploadedById: user.id, url: match![1] },
      select: { key: true },
    });
    const stored = await canvas.loadImage(
      path.join(process.cwd(), "public", ...asset!.key.split("/")),
    );
    expect([stored.width, stored.height]).toEqual([30, 30]);
  });

  it("stores side-by-side pictures as one landscape crop", async () => {
    let canvas: typeof import("@napi-rs/canvas");
    try {
      canvas = await import("@napi-rs/canvas");
    } catch {
      return;
    }

    const user = await db.user.create({
      data: {
        name: `M25 Row ${suffix}`,
        email: `m25-row-${suffix}@example.test`,
      },
      select: { id: true },
    });
    createdUserIds.push(user.id);

    const source = canvas.createCanvas(40, 40);
    const context = source.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 40, 40);
    context.fillStyle = "#1a73e8";
    context.fillRect(4, 8, 32, 16);

    const result = await applyExtractedImages(
      [
        {
          ...draftWithImage("<p>[[IMG1]] Both [[IMG2]]</p>"),
          images: [
            { ref: "1", box: [0.1, 0.2, 0.4, 0.6] },
            { ref: "2", box: [0.5, 0.2, 0.9, 0.6] },
          ],
        },
      ],
      {
        bytes: new Uint8Array(source.toBuffer("image/png")),
        mimeType: "image/png",
      },
      { institutionId: null, uploadedById: user.id },
    );

    expect(result.added).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.drafts[0].stem.match(/<img /g) ?? []).toHaveLength(1);

    const assets = await db.mediaAsset.findMany({
      where: { uploadedById: user.id },
      select: { key: true },
    });
    expect(assets).toHaveLength(1);

    const stored = await canvas.loadImage(
      path.join(process.cwd(), "public", ...assets[0].key.split("/")),
    );
    expect([stored.width, stored.height]).toEqual([32, 16]);
  });
});
