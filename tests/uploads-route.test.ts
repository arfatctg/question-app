import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/uploads/[...path]/route";

const ROOT = path.join(process.cwd(), "public", "uploads");
const NAME = `route-test-${Date.now().toString(36)}`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function get(...segments: string[]) {
  return GET(new Request(`http://localhost/uploads/${segments.join("/")}`), {
    params: Promise.resolve({ path: segments }),
  });
}

describe("uploads route", () => {
  beforeAll(async () => {
    await mkdir(path.join(ROOT, "questions"), { recursive: true });
    await mkdir(path.join(ROOT, "books", NAME, "inline"), { recursive: true });
    await writeFile(path.join(ROOT, "questions", `${NAME}.png`), PNG);
    await writeFile(path.join(ROOT, "books", NAME, "inline", `${NAME}.png`), PNG);
    await writeFile(path.join(ROOT, "questions", `${NAME}.html`), "<p>hi</p>");
  });

  afterAll(async () => {
    await rm(path.join(ROOT, "questions", `${NAME}.png`), { force: true });
    await rm(path.join(ROOT, "questions", `${NAME}.html`), { force: true });
    await rm(path.join(ROOT, "books", NAME), { recursive: true, force: true });
  });

  it("serves a file written to disk at request time", async () => {
    const response = await get("questions", `${NAME}.png`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG);
  });

  it("serves nested book assets", async () => {
    const response = await get("books", NAME, "inline", `${NAME}.png`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
  });

  it("refuses unknown folders, unsafe segments and other file types", async () => {
    expect((await get("secrets", `${NAME}.png`)).status).toBe(404);
    expect((await get("questions", "..", "..", "package.json")).status).toBe(404);
    expect((await get("questions", `${NAME}.html`)).status).toBe(404);
  });

  it("returns 404 for a missing file", async () => {
    expect((await get("questions", `${NAME}-missing.png`)).status).toBe(404);
  });
});
