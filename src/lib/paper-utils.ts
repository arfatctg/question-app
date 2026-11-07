export const MAX_PAPER_ITEMS = 200;

export function clampItemMarks(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  const rounded = Math.round(value * 2) / 2;
  return Math.min(100, Math.max(0.5, rounded));
}

export function findDuplicateQuestionIds(
  items: { questionId: string; snapshot: { fingerprint: string | null } }[],
) {
  const seen = new Map<string, string[]>();
  for (const item of items) {
    const fingerprint = item.snapshot.fingerprint;
    if (!fingerprint) continue;
    const group = seen.get(fingerprint) ?? [];
    group.push(item.questionId);
    seen.set(fingerprint, group);
  }
  const duplicates = new Set<string>();
  for (const group of seen.values()) {
    if (group.length < 2) continue;
    for (const id of group) duplicates.add(id);
  }
  return [...duplicates];
}
