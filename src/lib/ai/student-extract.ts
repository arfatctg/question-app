import {
  callProvider,
  loadAiConfig,
  type ProviderAttachment,
} from "@/lib/ai/provider";
import type { BulkStudentRow } from "@/lib/student-actions";

const STUDENT_LIST_PROMPT = `You are reading a school/coaching student register or list from one or more page images.
Extract every student row across all images in reading order and return ONLY valid JSON in this exact format:
{"students":[{"rollNumber":1,"name":"...","nameBn":"...","fatherName":"...","motherName":"...","guardianName":"...","phone":"...","bloodGroup":"...","studentCode":"..."}]}

Rules:
- "rollNumber" must be a positive integer (convert Bengali digits ০-৯ to 0-9).
- "name" is the English name (or Bengali name if only one name column exists).
- "nameBn" is the Bengali name if printed; otherwise "".
- "fatherName", "motherName", "guardianName", "phone", "bloodGroup", "studentCode" are optional strings (leave "" if blank or not present).
- Skip empty/blank grid rows and header rows.
- Never invent students or values that are not visible in the image.`;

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
    students.push({
      rollNumber: roll,
      name,
      nameBn: String(row.nameBn ?? "").trim() || undefined,
      fatherName: String(row.fatherName ?? "").trim() || undefined,
      motherName: String(row.motherName ?? "").trim() || undefined,
      guardianName: String(row.guardianName ?? "").trim() || undefined,
      phone: String(row.phone ?? "").trim() || undefined,
      bloodGroup: String(row.bloodGroup ?? "").trim() || undefined,
      studentCode: String(row.studentCode ?? "").trim() || undefined,
    });
  }

  return { ok: true, students };
}
