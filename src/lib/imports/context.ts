import { query } from "@/lib/db";
import type { SessionPayload } from "@/lib/session";
import type { CellValue } from "@/lib/imports/cells";
import type { ImportCatalogEntry, ImportPreview, ImportRowOutcome } from "@/lib/imports/types";
import type { ReportColumn, ReportRow } from "@/lib/reports/types";

// Server-side plumbing shared by every import (lib/imports/registry.ts).

// One data row of the file. `values` has every template column: null when
// the cell is blank or the column isn't in the file at all.
export type ImportRow = {
  number: number; // the spreadsheet row number (the header is row 1)
  values: Record<string, CellValue>;
};

// A problem with one row: thrown from applyRow, shown in the preview, and
// that row's writes are undone (lib/db.ts's withSavepoint).
export class ImportRowError extends Error {
  constructor(
    message: string,
    public column: string | null = null
  ) {
    super(message);
  }
}

export type ImportRunContext = {
  session: SessionPayload;
  isAdmin: boolean;
  actor: { id: number; username: string };
  // "Update existing records" switched on.
  update: boolean;
  // false while previewing: the same run, rolled back at the end. Work that
  // only matters for real (hashing a password, emailing) can skip it.
  commit: boolean;
  // Reference data (departments, usernames, ...) loaded once per run.
  memo<T>(key: string, load: () => Promise<T>): Promise<T>;
  // A row for the one-time result file (catalog's resultFile).
  addResultRow(row: ReportRow): void;
  // Something for this person's summary email (the import decides what),
  // sent once by afterCommit after a real import (scoped 2026-11-22: one
  // email per person, never one per row). A row that fails means nothing is
  // saved and nothing is sent, so a queued item never outlives its row.
  notify(userId: number, item: unknown): void;
  notifications: Map<number, unknown[]>;
  // A warning on the row being applied: it will import, but the person
  // should look first (shown in the preview; a tick is asked for). Dropped
  // if the row then fails.
  warn(column: string | null, message: string): void;
  // Per-run working space for an import (e.g. the plans import's preview).
  scratch: Map<string, unknown>;
};

export type AppliedRow = Omit<ImportRowOutcome, "row">;

export type ImportDefinition = {
  catalog: ImportCatalogEntry;
  // The same rule as the form that adds this record.
  canRun(session: SessionPayload): Promise<boolean>;
  // Adds or (with ctx.update) updates the record in this row through the
  // same lib functions as the form. Throws ImportRowError for a problem.
  applyRow(row: ImportRow, ctx: ImportRunContext): Promise<AppliedRow>;
  // A file handed over once after a real import, e.g. temporary passwords.
  resultFile?: { fileName: string; note: string; columns: ReportColumn[] };
  // After a real import has been saved: e.g. the summary emails.
  afterCommit?(ctx: ImportRunContext): Promise<void>;
  // "Download current records": rows in this template's own columns, so the
  // file can be edited and imported back with "Update existing records".
  exportRows?(session: SessionPayload): Promise<ReportRow[]>;
  // What the import will build, shown in the preview (e.g. a plan graph).
  // Built from what applyRow recorded in ctx.scratch.
  previewOf?(ctx: ImportRunContext): ImportPreview | null;
};

// The column's header, for messages ("Email is required ...").
export function headerOf(def: ImportDefinition, key: string): string {
  return def.catalog.columns.find((c) => c.key === key)?.header ?? key;
}

// Typed reads of a row's cells (the engine has already checked each one
// against its column type).
export function textOf(row: ImportRow, key: string): string | null {
  const v = row.values[key];
  return typeof v === "string" ? v : null;
}

export function numberOf(row: ImportRow, key: string): number | null {
  const v = row.values[key];
  return typeof v === "number" ? v : null;
}

export function booleanOf(row: ImportRow, key: string): boolean | null {
  const v = row.values[key];
  return typeof v === "boolean" ? v : null;
}

export function listOf(row: ImportRow, key: string): string[] | null {
  const v = row.values[key];
  return Array.isArray(v) ? v : null;
}

// A username in the file → that person's id, for every import (people are
// named by username, scoped 2026-11-22). Exact match first, else a
// case-insensitive one if only one account fits. Loaded once per import.
export async function userIdByUsername(ctx: ImportRunContext, username: string, column: string): Promise<number> {
  const users = await ctx.memo("users", async () => {
    const res = await query<{ id: number; username: string }>(`SELECT id, username FROM users`);
    const exact = new Map(res.rows.map((u) => [u.username, u.id]));
    const lower = new Map<string, number[]>();
    for (const u of res.rows) {
      const key = u.username.toLowerCase();
      lower.set(key, [...(lower.get(key) ?? []), u.id]);
    }
    return { exact, lower };
  });
  const loose = users.lower.get(username.toLowerCase()) ?? [];
  const id = users.exact.get(username) ?? (loose.length === 1 ? loose[0] : undefined);
  if (id === undefined) throw new ImportRowError(`There's no one with the username "${username}"`, column);
  return id;
}

// A name in the file → that record's id (a facility, project, department,
// ...), loaded once per import with `load`. Names aren't unique in the
// database, so two records with the name is a problem, not a guess.
// Letter case and spaces at the ends don't matter.
export async function idByName(
  ctx: ImportRunContext,
  opts: {
    memoKey: string;
    what: string; // "facility", "project", ...
    column: string;
    name: string;
    load: () => Promise<{ id: number; name: string }[]>;
  }
): Promise<number> {
  const byName = await ctx.memo(`byName:${opts.memoKey}`, async () => {
    const map = new Map<string, number[]>();
    for (const item of await opts.load()) {
      const key = item.name.trim().toLowerCase();
      map.set(key, [...(map.get(key) ?? []), item.id]);
    }
    return map;
  });
  const ids = byName.get(opts.name.trim().toLowerCase()) ?? [];
  if (ids.length === 0) throw new ImportRowError(`There's no ${opts.what} called "${opts.name}"`, opts.column);
  if (ids.length > 1) throw new ImportRowError(`More than one ${opts.what} is called "${opts.name}"; rename one in the app first`, opts.column);
  return ids[0];
}
