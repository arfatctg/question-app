import { afterEach, describe, expect, it, vi } from "vitest";
import { callProvider } from "@/lib/ai/provider";

const attachment = {
  bytes: new Uint8Array([137, 80, 78, 71]),
  mimeType: "image/png",
  fileName: "page.png",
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
});
