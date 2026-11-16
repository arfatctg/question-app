import { cache } from "react";
import { db } from "@/lib/db";

export const PLATFORM_DEFAULTS_KEY = "platform.defaults";

/** The product name and shipped artwork, used until the master changes them. */
export const DEFAULT_BRAND_NAME = "EDUnEXAM";
export const DEFAULT_BRAND_LOGO = "/brand/logo.png";
export const DEFAULT_BRAND_FAVICON = "/brand/favicon.png";

export type Branding = {
  name: string;
  logoUrl: string;
  faviconUrl: string;
};

/** Only files this app stored itself are rendered, never an arbitrary URL. */
function uploadedUrl(value: unknown) {
  return typeof value === "string" && /^\/uploads\/platform\/[A-Za-z0-9._-]+$/.test(value)
    ? value
    : null;
}

/** Branding carried by the stored `platform.defaults` JSON, with fallbacks. */
export function readBranding(value: unknown): Branding {
  const stored =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const name =
    typeof stored.platformName === "string" ? stored.platformName.trim() : "";

  return {
    name: name || DEFAULT_BRAND_NAME,
    logoUrl: uploadedUrl(stored.logoUrl) ?? DEFAULT_BRAND_LOGO,
    faviconUrl: uploadedUrl(stored.faviconUrl) ?? DEFAULT_BRAND_FAVICON,
  };
}

/** Per-request branding; React's `cache` keeps it to one query per render. */
export const getBranding = cache(async (): Promise<Branding> => {
  const row = await db.platformSetting.findUnique({
    where: { key: PLATFORM_DEFAULTS_KEY },
    select: { value: true },
  });
  return readBranding(row?.value);
});
