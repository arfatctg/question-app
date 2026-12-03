/**
 * The "question type" filter carries either a registry key or an imported
 * (মেডহাবি) type name, so one select submits both forms with a prefix.
 */
export type QuestionTypeFilter = {
  questionTypeKey: string;
  sourceType: string;
};

const KEY_PREFIX = "key:";
const SOURCE_PREFIX = "src:";

export function parseQuestionTypeFilter(raw: string): QuestionTypeFilter {
  const value = raw.trim();
  if (value.startsWith(KEY_PREFIX)) {
    return {
      questionTypeKey: value.slice(KEY_PREFIX.length).trim().slice(0, 80),
      sourceType: "",
    };
  }
  if (value.startsWith(SOURCE_PREFIX)) {
    return {
      questionTypeKey: "",
      sourceType: value.slice(SOURCE_PREFIX.length).trim().slice(0, 80),
    };
  }
  return { questionTypeKey: "", sourceType: "" };
}

export function questionTypeFilterValue(fields: {
  questionTypeKey?: string | null;
  sourceType?: string | null;
}): string {
  const key = fields.questionTypeKey?.trim();
  if (key) return `${KEY_PREFIX}${key}`;
  const source = fields.sourceType?.trim();
  if (source) return `${SOURCE_PREFIX}${source}`;
  return "";
}

export type QuestionTypeFilterOption = { value: string; label: string };

/**
 * Options for the type filter: the registry types that have rows in the
 * current scope, in registry order, then imported names the registry misses.
 */
export function buildQuestionTypeFilterOptions(input: {
  keys: readonly string[];
  sourceTypes: readonly string[];
  types: readonly { key: string; label: string; labelBn: string }[];
  bengali: boolean;
}): QuestionTypeFilterOption[] {
  const order = new Map(input.types.map((type, index) => [type.key, index]));
  const keys = [...new Set(input.keys)].sort((a, b) => {
    const left = order.get(a) ?? Number.MAX_SAFE_INTEGER;
    const right = order.get(b) ?? Number.MAX_SAFE_INTEGER;
    return left - right || a.localeCompare(b);
  });

  const options: QuestionTypeFilterOption[] = [];
  const labels = new Set<string>();
  for (const key of keys) {
    const type = input.types.find((entry) => entry.key === key);
    const label = type ? (input.bengali ? type.labelBn : type.label) : key;
    labels.add(label);
    options.push({ value: `${KEY_PREFIX}${key}`, label });
  }
  for (const source of input.sourceTypes) {
    if (labels.has(source)) continue;
    labels.add(source);
    options.push({ value: `${SOURCE_PREFIX}${source}`, label: source });
  }
  return options;
}
