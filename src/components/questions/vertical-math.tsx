import type {
  VerticalMath as VerticalMathData,
  VerticalMathOperator,
} from "@/lib/group-kinds";

export const VERTICAL_MATH_OPERATORS: VerticalMathOperator[] = ["+", "-", "×", "÷"];

/**
 * Best-effort parser to pre-fill vertical math inputs when toggling vertical
 * mode on an existing inline arithmetic prompt like "২৬ + ৩৭" or "৬০ - ৬".
 */
export function parseInlineToVerticalMath(prompt: string): VerticalMathData {
  const clean = prompt.trim();
  const match = /^(.*?)\s*([+\-−×*÷/])\s*(.+)$/.exec(clean);
  if (match) {
    const rawOp = match[2];
    const operator: VerticalMathOperator =
      rawOp === "-" || rawOp === "−"
        ? "-"
        : rawOp === "×" || rawOp === "*"
          ? "×"
          : rawOp === "÷" || rawOp === "/"
            ? "÷"
            : "+";
    const left = match[1].trim();
    const right = match[3].replace(/=\s*$/, "").trim();
    if (left && right) return { numbers: [left, right], operator };
  }
  return { numbers: ["", ""], operator: "+" };
}

/**
 * Compact inline editor for stacked vertical arithmetic (2 to 5 numbers + operator).
 */
export function VerticalMathInputs({
  value,
  onChange,
}: {
  value: VerticalMathData;
  onChange: (next: VerticalMathData) => void;
}) {
  const nums = value.numbers.length >= 2 ? value.numbers : ["", ""];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-white px-2.5 py-2 text-xs">
      <select
        aria-label="Operator"
        value={value.operator}
        onChange={(e) =>
          onChange({
            numbers: nums,
            operator: e.target.value as VerticalMathOperator,
          })
        }
        className="h-8 rounded-lg border border-border bg-surface px-2 text-sm font-semibold"
      >
        {VERTICAL_MATH_OPERATORS.map((op) => (
          <option key={op} value={op}>
            {op === "-" ? "−" : op}
          </option>
        ))}
      </select>
      {nums.map((num, idx) => (
        <input
          key={idx}
          type="text"
          value={num}
          maxLength={24}
          placeholder={idx === 0 ? "২৬" : idx === 1 ? "৩৭" : "১২"}
          onChange={(e) => {
            const next = nums.map((n, i) => (i === idx ? e.target.value : n));
            onChange({ numbers: next, operator: value.operator });
          }}
          className="font-bengali h-8 w-20 rounded-lg border border-border bg-background px-2 text-right text-sm tabular-nums"
        />
      ))}
      {nums.length < 5 ? (
        <button
          type="button"
          onClick={() => onChange({ numbers: [...nums, ""], operator: value.operator })}
          className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          + Row
        </button>
      ) : null}
      {nums.length > 2 ? (
        <button
          type="button"
          onClick={() =>
            onChange({ numbers: nums.slice(0, -1), operator: value.operator })
          }
          className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          − Row
        </button>
      ) : null}
      {nums.filter((n) => n.trim()).length >= 2 ? (
        <div className="ml-auto rounded-lg bg-surface/70 px-2.5 py-1 text-foreground">
          <VerticalMath data={{ numbers: nums, operator: value.operator }} compact />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Renders a stacked vertical arithmetic problem (addition, subtraction,
 * multiplication) with right-aligned digits, the operator beside the bottom
 * row, and a solid horizontal underline below for writing the answer.
 */
export function VerticalMath({
  data,
  compact = false,
}: {
  data: VerticalMathData;
  compact?: boolean;
}) {
  const nums = data.numbers.filter((n) => n.trim().length > 0);
  if (nums.length < 2) return null;
  const op = data.operator === "-" ? "−" : data.operator;

  return (
    <div
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "flex-end",
        fontVariantNumeric: "tabular-nums",
        lineHeight: compact ? 1.25 : 1.35,
        paddingBottom: compact ? "2px" : "1.1em",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "auto auto",
          columnGap: compact ? "0.45em" : "0.65em",
          borderBottom: "1.25px solid currentColor",
          padding: compact ? "0 3px 1px 3px" : "0 6px 2px 6px",
          minWidth: compact ? "3.2em" : "4.2em",
        }}
      >
        {nums.map((num, idx) => {
          const isLast = idx === nums.length - 1;
          return (
            <div key={idx} style={{ display: "contents" }}>
              <span style={{ textAlign: "left", paddingRight: "0.1em" }}>
                {isLast ? op : ""}
              </span>
              <span style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                {num}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
