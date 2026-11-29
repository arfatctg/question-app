import { afterEach, describe, expect, it, vi } from "vitest";
import { callProvider } from "@/lib/ai/provider";

const attachment = {
  bytes: new Uint8Array([137, 80, 78, 71]),
  mimeType: "image/png",
  fileName: "page.png",
};

const config = {
  provider: "openrouter",
  model: "google/gemini-3.1-flash-image",
  apiKey: "test",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("callProvider content shapes", () => {
  it("reads a plain string reply", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"questions":[]}' } }],
            usage: { total_tokens: 5 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    const result = await callProvider(
      {
        provider: "openrouter",
        model: "google/gemini-3.1-flash-image",
        apiKey: "test",
      },
      { prompt: "read this", attachment },
    );

    expect(result.ok && result.text).toBe('{"questions":[]}');
  });

  it("joins text parts from an image-capable model", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: [
                    { type: "text", text: '{"questions":' },
                    { type: "image", image_url: { url: "data:image/png;base64,AA==" } },
                    { type: "text", text: "[]}" },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    const result = await callProvider(
      {
        provider: "openrouter",
        model: "google/gemini-3.1-flash-image",
        apiKey: "test",
      },
      { prompt: "read this", attachment },
    );

    expect(result.ok && result.text).toBe('{"questions":[]}');
  });

  it("asks for an image and reads both reply shapes", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "",
                  images: [
                    {
                      type: "image_url",
                      image_url: { url: "data:image/png;base64,iVBORw0KGgo=" },
                    },
                    { b64_json: "iVBORw0KGgo=", mime_type: "image/jpeg" },
                  ],
                },
              },
            ],
            usage: { total_tokens: 12 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const result = await callProvider(config, {
      prompt: "enhance",
      attachment,
      imageOutput: true,
    });

    expect(body.modalities).toEqual(["image", "text"]);
    expect(body).not.toHaveProperty("response_format");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toBe("");
    expect(result.images?.map((image) => image.mimeType)).toEqual([
      "image/png",
      "image/jpeg",
    ]);
    expect(Buffer.from(result.images![0].bytes).toString("base64")).toBe(
      "iVBORw0KGgo=",
    );
  });
});
