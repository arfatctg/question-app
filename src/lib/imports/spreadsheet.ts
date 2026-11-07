export type Cell = string;
export type Sheet = { headers: string[]; rows: Cell[][] };

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;

/** RFC 4180 CSV, tolerant of BOM, CRLF and stray quotes. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function cellToString(value: unknown) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
}

function toSheet(matrix: unknown[][]): Sheet {
  const cleaned = matrix
    .map((row) => row.map(cellToString))
    .filter((row) => row.some((cell) => cell.length > 0));

  const [headerRow = [], ...body] = cleaned;
  const headers = headerRow.map((cell) => cell.trim());

  return {
    headers,
    rows: body.filter((row) => row.some((cell) => cell.length > 0)),
  };
}

export type ParseResult =
  | { ok: true; sheet: Sheet; kind: "CSV" | "XLSX" }
  | { ok: false; error: string };

export async function parseSpreadsheet(file: File): Promise<ParseResult> {
  if (file.size === 0) return { ok: false, error: "Choose a file to import." };
  if (file.size > MAX_IMPORT_BYTES) {
    return { ok: false, error: "Import files must be 8 MB or smaller." };
  }

  const name = file.name.toLowerCase();
  const isCsv = name.endsWith(".csv");
  const isXlsx = name.endsWith(".xlsx");

  if (!isCsv && !isXlsx) {
    return { ok: false, error: "Upload a .csv or .xlsx file." };
  }

  try {
    if (isCsv) {
      const text = await file.text();
      const matrix = parseCsv(text);
      const sheet = toSheet(matrix);
      if (sheet.rows.length > MAX_IMPORT_ROWS) {
        return {
          ok: false,
          error: `Import at most ${MAX_IMPORT_ROWS} rows per file. Split the sheet and try again.`,
        };
      }
      return { ok: true, sheet, kind: "CSV" };
    }

    const { readSheet } = await import("read-excel-file/node");
    const matrix = await readSheet(Buffer.from(await file.arrayBuffer()));
    const sheet = toSheet(matrix as unknown as unknown[][]);
    if (sheet.rows.length > MAX_IMPORT_ROWS) {
      return {
        ok: false,
        error: `Import at most ${MAX_IMPORT_ROWS} rows per file. Split the sheet and try again.`,
      };
    }
    return { ok: true, sheet, kind: "XLSX" };
  } catch {
    return {
      ok: false,
      error: "That file could not be read. Save it as .csv or .xlsx and try again.",
    };
  }
}

export const TEMPLATE_HEADERS = [
  "type",
  "class",
  "subject",
  "chapter",
  "lesson",
  "language",
  "stem",
  "option_a",
  "option_b",
  "option_c",
  "option_d",
  "correct",
  "explanation",
  "part_a",
  "part_a_marks",
  "part_b",
  "part_b_marks",
  "part_c",
  "part_c_marks",
  "marks",
  "source",
] as const;

const TEMPLATE_ROWS: string[][] = [
  [
    "MCQ",
    "Class 6",
    "English",
    "",
    "",
    "EN",
    "What is the capital of Bangladesh?",
    "Dhaka",
    "Chattogram",
    "Khulna",
    "Sylhet",
    "A",
    "Dhaka has been the capital since 1971.",
    "",
    "",
    "",
    "",
    "",
    "",
    "1",
    "Board question",
  ],
  [
    "CQ",
    "Class 6",
    "Bangla",
    "",
    "",
    "BN",
    "Read the passage and answer the questions.",
    "",
    "",
    "",
    "",
    "",
    "",
    "What is the main idea of the passage?",
    "2",
    "Give an example from the passage.",
    "2",
    "",
    "",
    "",
    "",
  ],
];

function csvCell(value: string) {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function buildTemplateCsv() {
  const lines = [TEMPLATE_HEADERS.join(",")];
  for (const row of TEMPLATE_ROWS) {
    lines.push(row.map(csvCell).join(","));
  }
  return lines.join("\r\n");
}
