import type { ImportColumn } from "@/lib/imports/types";
import { muscatInputToUTC, toMuscatDateInput, toMuscatTimeInput } from "@/lib/time";

// One cell, read by its column's type (lib/imports/types.ts). Pure. A blank
// cell is always null here; whether that's allowed (a required column) or
// means "leave unchanged" (an update) is the engine's and the import's call.

export type CellValue = string | number | boolean | string[] | null;
export type CellResult = { ok: true; value: CellValue } | { ok: false; error: string };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::\d{2})?$/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;
const THOUSANDS = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/;

const DATE_HINT =
  "Use YYYY-MM-DD, e.g. 2026-11-22. If Excel changed it, format the column as Text (or as yyyy-mm-dd) before saving.";

export function isValidIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function parseNumber(text: string): number | null {
  const plain = THOUSANDS.test(text) ? text.replace(/,/g, "") : text;
  if (!PLAIN_NUMBER.test(plain)) return null;
  const n = Number(plain);
  return Number.isFinite(n) ? n : null;
}

export function parseCell(raw: string, column: ImportColumn): CellResult {
  const text = raw.trim();
  if (text === "") return { ok: true, value: null };
  switch (column.type) {
    case "text":
    case "username":
      return { ok: true, value: text };
    case "usernames": {
      const names = Array.from(new Set(text.split(/[;,]/).map((s) => s.trim()).filter(Boolean)));
      return { ok: true, value: names.length ? names : null };
    }
    case "integer": {
      const n = parseNumber(text);
      if (n === null || !Number.isInteger(n)) return { ok: false, error: `"${text}" isn't a whole number` };
      return { ok: true, value: n };
    }
    case "number": {
      const n = parseNumber(text);
      if (n === null) return { ok: false, error: `"${text}" isn't a number (use a dot for decimals, e.g. 850.500)` };
      return { ok: true, value: n };
    }
    case "date":
      if (!isValidIsoDate(text)) return { ok: false, error: `"${text}" isn't a date. ${DATE_HINT}` };
      return { ok: true, value: text };
    case "datetime": {
      const m = DATETIME.exec(text);
      const hour = m ? Number(m[2]) : NaN;
      const minute = m ? Number(m[3]) : NaN;
      if (!m || !isValidIsoDate(m[1]) || hour > 23 || minute > 59) {
        return { ok: false, error: `"${text}" isn't a date and time. Use YYYY-MM-DD HH:MM (24-hour, Oman time), e.g. 2026-11-22 09:30.` };
      }
      return { ok: true, value: `${m[1]}T${String(hour).padStart(2, "0")}:${m[3]}` };
    }
    case "boolean": {
      const v = text.toLowerCase();
      if (["yes", "y", "true", "1"].includes(v)) return { ok: true, value: true };
      if (["no", "n", "false", "0"].includes(v)) return { ok: true, value: false };
      return { ok: false, error: `"${text}" should be yes or no` };
    }
    case "choice": {
      const match = (column.choices ?? []).find((c) => c.toLowerCase() === text.toLowerCase());
      if (!match) return { ok: false, error: `"${text}" should be one of: ${(column.choices ?? []).join(", ")}` };
      return { ok: true, value: match };
    }
  }
}

// A datetime cell ("YYYY-MM-DDTHH:MM", Oman time, as parseCell returns it)
// → the moment it means; and back, for an export.
export function muscatCellToDate(value: string): Date {
  const [date, time] = value.split("T");
  return muscatInputToUTC(date, time);
}

export function toMuscatCell(d: Date): string {
  return `${toMuscatDateInput(d)} ${toMuscatTimeInput(d)}`;
}
