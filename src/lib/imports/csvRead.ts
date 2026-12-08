// Reading an uploaded CSV (docs/erp-v6-roadmap.md, "Imports"). The other
// half of lib/reports/csv.ts: a file this app exported, or an import
// template filled in and saved from Excel, reads back to the same values.
// Pure, no database.

export type CsvReadResult = { ok: true; rows: string[][] } | { ok: false; error: string };

const BOM = "﻿";

// Excel's "CSV UTF-8" is what we ask for. A plain "CSV" from Excel is saved
// in the computer's own code page (Arabic or Western), and guessing which
// one would quietly garble names, so it's refused with how to fix it.
export function decodeCsv(bytes: Uint8Array): { ok: true; text: string } | { ok: false; error: string } {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return {
      ok: false,
      error:
        "This file isn't saved as UTF-8, so Arabic and other characters would come out wrong. In Excel use File → Save As → \"CSV UTF-8 (Comma delimited)\" and upload that file.",
    };
  }
  return { ok: true, text: text.startsWith(BOM) ? text.slice(1) : text };
}

// Comma, or semicolon where Excel's region settings use it: whichever
// appears more often in the first line, outside quotes.
export function detectDelimiter(text: string): "," | ";" {
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch === ",") commas++;
    else if (!quoted && ch === ";") semicolons++;
  }
  return semicolons > commas ? ";" : ",";
}

// RFC 4180: quoted cells may hold the delimiter, line breaks and doubled
// quotes. CRLF, LF and CR line endings are all accepted. Lines with nothing
// in them are dropped.
export function parseCsv(text: string): CsvReadResult {
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        cell += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      endRow();
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else {
      cell += ch;
    }
    i++;
  }
  if (quoted) return { ok: false, error: "The file ends inside a quoted cell (a \" is missing its closing quote)." };
  if (cell !== "" || row.length > 0) endRow();
  return { ok: true, rows };
}

// lib/reports/csv.ts puts an apostrophe before text that starts like a
// spreadsheet formula ("+968 9..." → "'+968 9..."). Taken off again here so
// an exported file round-trips unchanged.
export function unguardCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

// "Join date", "join_date" and "JOIN DATE" all name the same column.
export function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, "");
}
