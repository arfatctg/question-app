import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const STORAGE_ROOT = path.join(process.cwd(), "storage");

export function exportStorageKey(institutionId: string, exportId: string) {
  return `exports/${institutionId}/${exportId}.pdf`;
}

function resolveKey(key: string) {
  const absolute = path.resolve(STORAGE_ROOT, key);
  if (
    absolute !== STORAGE_ROOT &&
    !absolute.startsWith(`${STORAGE_ROOT}${path.sep}`)
  ) {
    throw new Error("Invalid export storage key.");
  }
  return absolute;
}

export async function writeExportFile(key: string, bytes: Uint8Array) {
  const absolute = resolveKey(key);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes);
}

export async function readExportFile(key: string) {
  return readFile(resolveKey(key));
}
