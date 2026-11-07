import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import type { PaperPrintOptions } from "@/lib/pdf/print-options";

type TokenBase = { exp: number };

export type PrintTokenPayload = TokenBase & {
  kind: "print";
  paperId: string;
  versionId: string | null;
  options: PaperPrintOptions;
};

export type DownloadTokenPayload = TokenBase & {
  kind: "download";
  exportId: string;
};

function sign(body: string) {
  return createHmac("sha256", env().AUTH_SECRET).update(body).digest("base64url");
}

export function createSignedToken(
  payload: Record<string, unknown>,
  ttlSeconds: number,
) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + ttlSeconds * 1000 }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifySignedToken<T extends TokenBase>(
  token: string | null | undefined,
): T | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = Buffer.from(sign(body));
  const provided = Buffer.from(signature);
  if (
    expected.length !== provided.length ||
    !timingSafeEqual(expected, provided)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as T;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
