import { cache } from "react";
import { PLATFORM_DEFAULTS_KEY } from "@/lib/branding";
import { db } from "@/lib/db";

/**
 * Textbooks are parked until the master turns them back on, so an absent or
 * malformed value reads as "off" rather than as "on".
 */
export function readBooksEnabled(value: unknown): boolean {
  const stored =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return stored.booksEnabled === true;
}

export const getBooksEnabled = cache(async (): Promise<boolean> => {
  const row = await db.platformSetting.findUnique({
    where: { key: PLATFORM_DEFAULTS_KEY },
    select: { value: true },
  });
  return readBooksEnabled(row?.value);
});
