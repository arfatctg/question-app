"use client";

import type { WritingGrid } from "@/lib/group-kinds";

const GRID_PRESETS: {
  label: string;
  prompt?: string;
  grid: WritingGrid;
}[] = [
  {
    label: "অ–ঔ (11)",
    grid: { columns: 6, cells: Array.from({ length: 11 }, () => "") },
  },
  {
    label: "ক–ঁ (39)",
    grid: { columns: 8, cells: Array.from({ length: 39 }, () => "") },
  },
  {
    label: "A–Z (26)",
    grid: { columns: 9, cells: Array.from({ length: 26 }, () => "") },
  },
  {
    label: "a–z (26)",
    grid: { columns: 9, cells: Array.from({ length: 26 }, () => "") },
  },
  {
    label: "১–৩০ (30)",
    grid: { columns: 8, cells: Array.from({ length: 30 }, () => "") },
  },
  {
    label: "1–20 (20)",
    grid: { columns: 7, cells: Array.from({ length: 20 }, () => "") },
  },
  {
    label: "Rearrange (10)",
    grid: {
      columns: 5,
      headerText: "ঐ, ঔ, ই, উ, ঋ, ও, এ, ঈ, আ, ঊ",
      cells: Array.from({ length: 10 }, () => ""),
    },
  },
  {
    label: "Gaps (1–20)",
    grid: {
      columns: 10,
      cells: [
        "1", "", "3", "", "5", "", "7", "", "9", "",
        "11", "", "13", "", "15", "", "17", "", "19", "",
      ],
    },
  },
];

function cellsToCsv(cells: string[]): string {
  if (cells.every((c) => !c.trim())) return "";
  return cells.map((c) => (c.trim() ? c.trim() : "_")).join(", ");
}

function parseCellsCsv(csv: string, fallbackCount: number): string[] {
  const trimmed = csv.trim();
  if (!trimmed) {
    return Array.from({ length: Math.max(1, fallbackCount) }, () => "");
  }
  return trimmed
    .split(",")
    .slice(0, 60)
    .map((part) => {
      const token = part.trim();
      return token === "_" || token === "-" || token === "□" ? "" : token;
    });
}

/**
 * Renders a Play/Nursery worksheet writing box grid:
 * - Optional full-width merged top row for scrambled letters/numbers (Rearrange)
 * - Bordered writable cells in a fixed-column grid, trimming partial last rows cleanly
 */
export function WritingGridView({
  data,
  compact = false,
}: {
  data: WritingGrid;
  compact?: boolean;
}) {
  const cols = Math.min(12, Math.max(2, data.columns || 8));
  const total = data.cells.length;
  if (total === 0) return null;

  const rowCount = Math.ceil(total / cols);
  const rows: (string | null)[][] = [];
  for (let r = 0; r < rowCount; r += 1) {
    const row: (string | null)[] = [];
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      row.push(idx < total ? (data.cells[idx] ?? "") : null);
    }
    rows.push(row);
  }

  const cellHeight = compact ? "22px" : `${data.cellHeightMm ?? 10.5}mm`;

  return (
    <table
      style={{
        width: "100%",
        borderCollapse: "collapse",
        tableLayout: "fixed",
        marginTop: compact ? "4px" : "5px",
      }}
    >
      <tbody>
        {data.headerText?.trim() ? (
          <tr>
            <td
              colSpan={cols}
              style={{
                border: "1px solid currentColor",
                textAlign: "center",
                padding: compact ? "3px 6px" : "5px 8px",
                fontWeight: 500,
                fontSize: compact ? "11px" : "inherit",
              }}
            >
              {data.headerText}
            </td>
          </tr>
        ) : null}
        {rows.map((row, rIdx) => (
          <tr key={rIdx}>
            {row.map((cell, cIdx) =>
              cell === null ? (
                <td
                  key={cIdx}
                  style={{
                    border: "none",
                    height: cellHeight,
                  }}
                />
              ) : (
                <td
                  key={cIdx}
                  style={{
                    border: "1px solid currentColor",
                    height: cellHeight,
                    padding: compact ? "1px 3px" : "2px 5px",
                    verticalAlign: "top",
                    textAlign: "left",
                    fontSize: compact ? "11px" : "inherit",
                    fontWeight: cell ? 600 : 400,
                  }}
                >
                  {cell || "\u00A0"}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Compact authoring UI for configuring a Play/Nursery worksheet box grid.
 */
export function WritingGridInputs({
  value,
  onChange,
}: {
  value: WritingGrid;
  onChange: (next: WritingGrid) => void;
}) {
  const cols = value.columns || 8;
  const count = value.cells.length || 10;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-white p-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-[11px] font-medium text-muted-foreground">
          Presets:
        </span>
        {GRID_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChange({ ...preset.grid, cells: [...preset.grid.cells] })}
            className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid gap-2 sm:grid-cols-[90px_90px_1fr]">
        <label className="flex flex-col gap-0.5">
          <span className="text-[11px] text-muted-foreground">Boxes</span>
          <input
            type="number"
            min={1}
            max={60}
            value={count}
            onChange={(e) => {
              const nextCount = Math.min(
                60,
                Math.max(1, Number.parseInt(e.target.value, 10) || 1),
              );
              const nextCells = Array.from(
                { length: nextCount },
                (_, idx) => value.cells[idx] ?? "",
              );
              onChange({ ...value, cells: nextCells });
            }}
            className="h-8 rounded-lg border border-border bg-background px-2 text-sm tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[11px] text-muted-foreground">Columns</span>
          <input
            type="number"
            min={2}
            max={12}
            value={cols}
            onChange={(e) => {
              const nextCols = Math.min(
                12,
                Math.max(2, Number.parseInt(e.target.value, 10) || 8),
              );
              onChange({ ...value, columns: nextCols });
            }}
            className="h-8 rounded-lg border border-border bg-background px-2 text-sm tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[11px] text-muted-foreground">
            Top scrambled header (optional — for Rearrange)
          </span>
          <input
            type="text"
            value={value.headerText ?? ""}
            maxLength={300}
            placeholder="e.g. ঐ, ঔ, ই, উ, ঋ, ও, এ, ঈ, আ, ঊ"
            onChange={(e) =>
              onChange({
                ...value,
                headerText: e.target.value || undefined,
              })
            }
            className="font-bengali h-8 rounded-lg border border-border bg-background px-2 text-sm"
          />
        </label>
      </div>

      <label className="flex flex-col gap-0.5">
        <span className="text-[11px] text-muted-foreground">
          Pre-filled cells &amp; gaps (optional — comma-separated, use _ for empty box; leave empty for all blank boxes)
        </span>
        <input
          type="text"
          value={cellsToCsv(value.cells)}
          onChange={(e) =>
            onChange({
              ...value,
              cells: parseCellsCsv(e.target.value, count),
            })
          }
          placeholder="e.g. ক, _, গ, _, ঙ, _   or   1, _, 3, _, 5, _   or   a, _, c, _, e, _"
          className="font-bengali h-8 rounded-lg border border-border bg-background px-2 text-sm"
        />
      </label>

      <div className="rounded-lg bg-surface/50 p-2 text-foreground">
        <WritingGridView data={value} compact />
      </div>
    </div>
  );
}
