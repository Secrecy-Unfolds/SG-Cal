import type { ReportCell, ReportColumn, ReportTable } from "@/lib/reports/types";

// The CSV half of a report (lib/reports/types.ts). Scoped 2026-11-17:
// "Excel-ready raw values", so:
//   - UTF-8 with a byte-order mark, so Excel opens Arabic names correctly
//   - CRLF line endings (RFC 4180, and what Excel writes)
//   - numbers and money as plain numbers (no thousands separators, no
//     currency text; the currency is its own column), dates as YYYY-MM-DD
//   - a text cell that starts like a formula (= + - @, tab, CR) gets a
//     leading apostrophe, so a name like "=HYPERLINK(...)" typed into the app
//     can't run as a formula when the file is opened in a spreadsheet.
//     Number and money columns are never touched, so negatives stay numbers.

export const CSV_BOM = "﻿";

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

function quote(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvCell(value: ReportCell, column: ReportColumn): string {
  if (value === null || value === "") return "";
  switch (column.type) {
    case "integer":
    case "number":
    case "money": {
      if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
      const trimmed = value.trim();
      // pg returns NUMERIC as a string ("1234.50"): kept exactly as stored.
      if (PLAIN_NUMBER.test(trimmed)) return trimmed;
      const n = Number(trimmed);
      return Number.isFinite(n) ? String(n) : "";
    }
    case "date":
      return quote(String(value));
    case "text": {
      const text = String(value);
      return quote(FORMULA_START.test(text) ? `'${text}` : text);
    }
  }
}

export function toCsv(table: ReportTable): string {
  const lines = [table.columns.map((c) => quote(c.header)).join(",")];
  for (const row of table.rows) {
    lines.push(table.columns.map((c) => csvCell(row[c.key] ?? null, c)).join(","));
  }
  return CSV_BOM + lines.join("\r\n") + "\r\n";
}
