import {
  callProvider,
  loadAiConfig,
  type ProviderAttachment,
} from "@/lib/ai/provider";
import type { BulkStudentRow } from "@/lib/student-actions";

const STUDENT_LIST_PROMPT = `You are reading a school/coaching student register or collection form (শিক্ষার্থীর তথ্য সংগ্রহ ফরম) from one or more page images.
Extract every student row across all images in reading order and return ONLY valid JSON in this exact format:
{"students":[{"rollNumber":1,"name":"...","nameBn":"...","fatherName":"...","fatherNameBn":"...","motherName":"...","motherNameBn":"...","guardianName":"...","guardianNameBn":"...","dateOfBirth":"YYYY-MM-DD","phone":"...","address":"...","addressBn":"...","bloodGroup":"...","studentCode":"..."}]}

Rules:
- "rollNumber" must be a positive integer (convert Bengali digits ০-৯ to 0-9).
- Bilingual auto-fill: For Student Name ("name" / "nameBn"), Father Name ("fatherName" / "fatherNameBn"), Mother Name ("motherName" / "motherNameBn"), Guardian Name ("guardianName" / "guardianNameBn"), and Address ("address" / "addressBn"):
  - If BOTH English and Bengali are written in the image, extract both accurately.
  - If ONLY Bengali is written, extract the Bengali field AND automatically transliterate/translate it into the English field.
  - If ONLY English is written, extract the English field AND automatically transliterate/translate it into the Bengali field.
  - If neither is written (the field is completely blank in the image), leave both "".
- "dateOfBirth" should be normalized to YYYY-MM-DD if visible (converting DD-MM-YYYY or DD/MM/YYYY and Bengali digits ০-৯); otherwise "".
- If Guardian Name ("guardianName" / "guardianNameBn") is blank/empty in the image, automatically set guardianName = fatherName and guardianNameBn = fatherNameBn.
- "phone", "bloodGroup", "studentCode" are optional strings (leave "" if blank or not present).
- Skip empty/blank grid rows and header rows.
- Never invent students or values that are not visible in the image (except transliterating/translating a present name or address into its missing English/Bengali counterpart).`;

function extractJsonObject(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export async function extractStudentsFromImages(
  images: { bytes: Uint8Array; mimeType: string; fileName?: string }[],
): Promise<
  | { ok: true; students: BulkStudentRow[] }
  | { ok: false; error: string }
> {
  if (images.length === 0) {
    return { ok: false, error: "No photos uploaded yet." };
  }

  const ai = await loadAiConfig();
  if (!ai.ok) return { ok: false, error: ai.error };

  const attachments: ProviderAttachment[] = images.map((img, i) => ({
    bytes: img.bytes,
    mimeType: img.mimeType,
    fileName: img.fileName ?? `page-${i + 1}.jpg`,
  }));

  const response = await callProvider(ai.config, {
    prompt: STUDENT_LIST_PROMPT,
    attachments,
    jsonMode: true,
  });
  if (!response.ok) return { ok: false, error: response.error };

  const parsed = extractJsonObject(response.text) as {
    students?: unknown[];
  } | null;
  const rawList = Array.isArray(parsed?.students) ? parsed.students : [];

  const students: BulkStudentRow[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const roll = Number.parseInt(String(row.rollNumber ?? ""), 10);
    const name = String(row.name ?? row.nameBn ?? "").trim();
    if (!Number.isFinite(roll) || roll < 1 || !name) continue;
    const fatherName = String(row.fatherName ?? "").trim() || undefined;
    const fatherNameBn = String(row.fatherNameBn ?? "").trim() || undefined;
    const guardianName =
      String(row.guardianName ?? "").trim() || fatherName || undefined;
    const guardianNameBn =
      String(row.guardianNameBn ?? "").trim() || fatherNameBn || undefined;
    students.push({
      rollNumber: roll,
      name,
      nameBn: String(row.nameBn ?? "").trim() || undefined,
      fatherName,
      fatherNameBn,
      motherName: String(row.motherName ?? "").trim() || undefined,
      motherNameBn: String(row.motherNameBn ?? "").trim() || undefined,
      guardianName,
      guardianNameBn,
      dateOfBirth: String(row.dateOfBirth ?? "").trim() || undefined,
      phone: String(row.phone ?? "").trim() || undefined,
      address: String(row.address ?? "").trim() || undefined,
      addressBn: String(row.addressBn ?? "").trim() || undefined,
      bloodGroup: String(row.bloodGroup ?? "").trim() || undefined,
      studentCode: String(row.studentCode ?? "").trim() || undefined,
    });
  }

  return { ok: true, students };
}
