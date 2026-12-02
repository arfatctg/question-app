import type { SectionTypeOption } from "@/lib/group-kinds";
import { groupKindDef } from "@/lib/group-kinds";
import type {
  PaperBuilderItem,
  PaperGroupSection,
  PaperQuestionSnapshot,
  PaperSectionTitle,
} from "@/lib/paper-types";
import { isGroupPayload } from "@/lib/questions";

/** A run of questions of one type, in the order the paper shows them. */
export type PaperGroup = {
  key: string;
  /** The teacher's heading; empty means "use the type's name". */
  title: string;
  label: string;
  labelBn: string;
  /** Answer any N; null means every question counts. */
  choose: number | null;
  instruction: string;
  hideTitle: boolean;
  items: PaperBuilderItem[];
};

export type PaperGroupTypeLabel = Pick<SectionTypeOption, "key" | "label" | "labelBn">;

/**
 * The group a question belongs to. The question-type registry key is the
 * stable identity; imported Bengali type names cover rows the registry has not
 * linked, and the plain type is the last resort. A GROUP row (a primary
 * paper's own section) is a block of its own.
 */
export function paperGroupKey(snapshot: PaperQuestionSnapshot): string {
  if (snapshot.type === "GROUP") return `group:${snapshot.questionId}`;
  return (
    snapshot.questionTypeKey?.trim() ||
    snapshot.sourceType?.trim() ||
    snapshot.type
  );
}

export function isGroupBlock(key: string) {
  return key.startsWith("group:");
}

/** The type's names, preferring the registry, then the imported name. */
export function typeLabelFor(
  question: {
    type: PaperQuestionSnapshot["type"];
    questionTypeKey?: string | null;
    sourceType?: string | null;
  },
  sectionTypes: readonly PaperGroupTypeLabel[] = [],
): { label: string; labelBn: string } {
  const key = question.questionTypeKey?.trim();
  if (key) {
    const match = sectionTypes.find((type) => type.key === key);
    if (match) return { label: match.label, labelBn: match.labelBn };
  }

  const imported = question.sourceType?.trim();
  if (imported && imported !== "CQ" && imported !== "MCQ" && imported !== "GROUP") {
    return { label: imported, labelBn: imported };
  }

  if (question.type === "MCQ")
    return { label: "Multiple choice", labelBn: "বহুনির্বাচনি প্রশ্ন" };
  if (question.type === "CQ")
    return { label: "Creative questions", labelBn: "সৃজনশীল প্রশ্ন" };
  return { label: question.type, labelBn: question.type };
}

export function resolveTypeLabel(
  snapshot: PaperQuestionSnapshot,
  sectionTypes: readonly PaperGroupTypeLabel[] = [],
): { label: string; labelBn: string } {
  if (snapshot.type === "GROUP" && isGroupPayload(snapshot.payload)) {
    const def = groupKindDef(snapshot.payload.groupKind);
    const label =
      snapshot.payload.label?.trim() ||
      def?.label ||
      snapshot.payload.groupKind ||
      "Section";
    const labelBn =
      snapshot.payload.labelBn?.trim() || def?.labelBn || label;
    return { label, labelBn };
  }

  return typeLabelFor(snapshot, sectionTypes);
}

/**
 * Buckets the flat list by type. Saved sections supply the order and the
 * teacher's titles; a group the saved list does not know appears where its
 * first question does. Groups with no questions disappear.
 */
export function groupPaperItems(
  items: readonly PaperBuilderItem[],
  sections: readonly PaperSectionTitle[] = [],
  sectionTypes: readonly PaperGroupTypeLabel[] = [],
): PaperGroup[] {
  const buckets = new Map<string, PaperBuilderItem[]>();
  for (const item of items) {
    const key = paperGroupKey(item.snapshot);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }

  const saved = new Map<
    string,
    { title: string; choose: number | null; instruction: string; hideTitle: boolean }
  >();
  const order: string[] = [];
  for (const section of sections) {
    const key = section.key.trim();
    if (!key || !buckets.has(key) || saved.has(key)) continue;
    saved.set(key, {
      title: section.title,
      choose:
        typeof section.choose === "number" && section.choose >= 1
          ? Math.floor(section.choose)
          : null,
      instruction: section.instruction?.trim() ?? "",
      hideTitle: section.hideTitle === true,
    });
    order.push(key);
  }
  for (const key of buckets.keys()) {
    if (!saved.has(key)) {
      saved.set(key, {
        title: "",
        choose: null,
        instruction: "",
        hideTitle: false,
      });
      order.push(key);
    }
  }

  return order.map((key) => {
    const groupItems = buckets.get(key) ?? [];
    const { label, labelBn } = resolveTypeLabel(groupItems[0].snapshot, sectionTypes);
    const meta = saved.get(key)!;
    return {
      key,
      title: meta.title.trim(),
      label,
      labelBn,
      choose: meta.choose,
      instruction: meta.instruction,
      hideTitle: meta.hideTitle,
      items: groupItems,
    };
  });
}

/** The flat list the rest of the builder works with, in group order. */
export function flattenGroups(groups: readonly PaperGroup[]): {
  items: PaperBuilderItem[];
  sections: PaperGroupSection[];
} {
  return {
    items: groups.flatMap((group) => group.items),
    sections: groups.map(
      ({ key, title, label, labelBn, choose, instruction, hideTitle }) => ({
        key,
        title,
        label,
        labelBn,
        ...(choose != null ? { choose } : {}),
        ...(instruction ? { instruction } : {}),
        ...(hideTitle ? { hideTitle } : {}),
      }),
    ),
  };
}

export function groupHeading(
  group: Pick<PaperGroup, "title" | "label" | "labelBn">,
  bengali: boolean,
) {
  return group.title.trim() || (bengali ? group.labelBn : group.label);
}

type MarksGroup = {
  items: readonly { marks: number }[];
  choose: number | null;
};

/** Marks a group contributes: only the required answers count. */
export function groupEffectiveMarks(group: MarksGroup) {
  const count =
    group.choose != null && group.choose >= 1
      ? Math.min(group.choose, group.items.length)
      : group.items.length;
  return group.items
    .slice(0, count)
    .reduce((sum, item) => sum + item.marks, 0);
}

export function effectivePaperMarks(groups: readonly MarksGroup[]) {
  return groups.reduce((sum, group) => sum + groupEffectiveMarks(group), 0);
}

/** The instruction and “answer any” note printed under a group heading. */
export function groupMetaLine(
  group: Pick<PaperGroup, "choose" | "instruction" | "items">,
  bengali: boolean,
  format: (value: number) => string = (value) => String(value),
) {
  const instruction = group.instruction.trim();
  if (
    group.choose != null &&
    group.choose >= 1 &&
    group.choose < group.items.length
  ) {
    const pick = bengali
      ? `যে কোনো ${format(group.choose)}টি`
      : `answer any ${format(group.choose)}`;
    return instruction ? `${instruction} (${pick})` : `(${pick})`;
  }
  return instruction;
}
