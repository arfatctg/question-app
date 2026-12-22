import { getT } from "@/i18n/server";
import type { PrimaryScanKind, PrimaryScanSectionDraft } from "@/lib/ai/primary-scan";
import {
  formatVerticalMathPrompt,
  normalizeWritingGrid,
  type GroupItem,
  type VerticalMathOperator,
} from "@/lib/group-kinds";
import type { PrimarySectionScope } from "@/lib/primary-section-actions";
import {
  listPrimarySections,
  savePrimarySection,
} from "@/lib/primary-section-actions";
import { normalizeForCompare, stripHtml } from "@/lib/questions";
import { sectionTypeForTarget } from "@/lib/section-types";

export type PrimaryBankSectionResult = {
  groupKind: string;
  added: number;
  skipped: number;
  error?: string;
};

export function itemKey(item: GroupItem) {
  return `${normalizeForCompare(item.prompt)}|${normalizeForCompare(item.answer ?? "")}`;
}

export function cleanItem(item: GroupItem, shape: string): GroupItem | null {
  const vmNums = Array.isArray(item.verticalMath?.numbers)
    ? item.verticalMath.numbers
        .filter((n): n is string => typeof n === "string")
        .map((n) => n.trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 5)
    : [];
  const rawOp =
    typeof item.verticalMath?.operator === "string"
      ? item.verticalMath.operator.trim()
      : "";
  const vmOp: VerticalMathOperator =
    rawOp === "-" || rawOp === "−"
      ? "-"
      : rawOp === "×" || rawOp === "*" || rawOp === "x"
        ? "×"
        : rawOp === "÷" || rawOp === "/"
          ? "÷"
          : "+";
  const verticalMath =
    vmNums.length >= 2 ? { numbers: vmNums, operator: vmOp } : undefined;
  const writingGrid = normalizeWritingGrid(item.writingGrid);

  const rawPrompt = stripHtml(item.prompt).trim().slice(0, 300);
  const prompt =
    rawPrompt || (verticalMath ? formatVerticalMathPrompt(verticalMath) : "");
  const isAllowedImage = (v: unknown): v is string =>
    typeof v === "string" &&
    (v.trim().startsWith("data:image/") || v.trim().startsWith("/uploads/"));
  const imageUrls = Array.isArray(item.imageUrls)
    ? item.imageUrls.filter(isAllowedImage).map((u) => u.trim()).slice(0, 10)
    : [];
  const imageUrl = isAllowedImage(item.imageUrl) ? item.imageUrl.trim() : undefined;

  if (
    !prompt &&
    !verticalMath &&
    !writingGrid &&
    imageUrls.length === 0 &&
    !imageUrl
  ) {
    return null;
  }

  const cleaned: GroupItem = { prompt };
  if (verticalMath) cleaned.verticalMath = verticalMath;
  if (writingGrid) cleaned.writingGrid = writingGrid;
  if (imageUrls.length > 0) cleaned.imageUrls = imageUrls;
  else if (imageUrl) cleaned.imageUrl = imageUrl;
  const answer = stripHtml(item.answer ?? "").trim().slice(0, 300);
  if (answer) cleaned.answer = answer;
  const chapterId =
    typeof item.chapterId === "string" ? item.chapterId.trim() : "";
  if (chapterId && chapterId.length <= 64) cleaned.chapterId = chapterId;

  if (shape === "mcq") {
    const options = (item.options ?? [])
      .map((option) => stripHtml(option).trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 6);
    if (options.length >= 2) {
      cleaned.options = options;
      if (
        typeof item.correctIndex === "number" &&
        Number.isInteger(item.correctIndex) &&
        item.correctIndex >= 0 &&
        item.correctIndex < options.length
      ) {
        cleaned.correctIndex = item.correctIndex;
      }
    }
  }

  return cleaned;
}

/**
 * Appends reviewed sections to a primary bank, one saved section per type. The
 * scan, the curriculum generator and the paper flow all land here, so the
 * caller states which bank it writes to.
 */
export async function appendSectionsToBank(input: {
  scope: PrimarySectionScope;
  classId: string;
  link: { id: string; subjectId: string };
  level: number;
  requested: PrimaryScanSectionDraft[];
  allowed: Map<string, PrimaryScanKind>;
  alreadyCommitted: Set<string>;
}): Promise<{
  results: PrimaryBankSectionResult[];
  savedKinds: string[];
  added: number;
}> {
  const t = await getT();
  const existing = await listPrimarySections({
    scope: input.scope,
    classId: input.classId,
    subjectId: input.link.subjectId,
  });
  const bankKeys = new Map<string, Set<string>>();
  if (existing.ok) {
    for (const section of existing.sections) {
      bankKeys.set(
        section.payload.groupKind,
        new Set(section.payload.items.map(itemKey)),
      );
    }
  }

  const results: PrimaryBankSectionResult[] = [];
  const savedKinds: string[] = [];

  for (const section of input.requested) {
    const kind = typeof section.groupKind === "string" ? section.groupKind : "";
    const rawItems = Array.isArray(section.items) ? section.items : [];

    if (input.alreadyCommitted.has(kind)) {
      results.push({ groupKind: kind, added: 0, skipped: rawItems.length });
      continue;
    }
    const kindDef = input.allowed.get(kind);
    if (!kindDef) {
      results.push({
        groupKind: kind,
        added: 0,
        skipped: rawItems.length,
        error: t("That section type is not offered for this class and subject."),
      });
      continue;
    }
    const type = await sectionTypeForTarget(
      kind,
      input.level,
      input.link.subjectId,
    );
    if (!type) {
      results.push({
        groupKind: kind,
        added: 0,
        skipped: rawItems.length,
        error: t("That section type is not offered for this class and subject."),
      });
      continue;
    }

    const known = bankKeys.get(kind) ?? new Set<string>();
    const fresh: GroupItem[] = [];
    let skipped = 0;
    for (const raw of rawItems) {
      const item = cleanItem(raw, kindDef.shape);
      if (!item) {
        skipped += 1;
        continue;
      }
      const key = itemKey(item);
      if (known.has(key)) {
        skipped += 1;
        continue;
      }
      known.add(key);
      fresh.push(item);
    }

    if (fresh.length === 0) {
      results.push({ groupKind: kind, added: 0, skipped });
      savedKinds.push(kind);
      continue;
    }

    const saved = await savePrimarySection({
      scope: input.scope,
      classId: input.classId,
      classSubjectId: input.link.id,
      sectionTypeId: type.id,
      items: fresh,
      append: true,
      status: null,
    });
    if (!saved.ok) {
      results.push({
        groupKind: kind,
        added: 0,
        skipped,
        error: saved.error,
      });
      continue;
    }

    bankKeys.set(kind, known);
    savedKinds.push(kind);
    results.push({ groupKind: kind, added: fresh.length, skipped });
  }

  return {
    results,
    savedKinds,
    added: results.reduce((sum, result) => sum + result.added, 0),
  };
}
