import { query, runInTransaction, withSavepoint } from "@/lib/db";
import { isAdminLevel } from "@/lib/users";
import type { SessionPayload } from "@/lib/session";
import { decodeCsv, normalizeHeader, parseCsv, unguardCell } from "@/lib/imports/csvRead";
import { parseCell, type CellValue } from "@/lib/imports/cells";
import { ImportRowError, type ImportDefinition, type ImportRow, type ImportRunContext } from "@/lib/imports/context";
import { toCsv } from "@/lib/reports/csv";
import type { ReportRow } from "@/lib/reports/types";
import {
  IMPORT_MAX_ROWS,
  type ImportColumn,
  type ImportHistoryRow,
  type ImportOutcome,
  type ImportProblem,
  type ImportRowOutcome,
} from "@/lib/imports/types";

// The import engine (docs/erp-v6-roadmap.md, "Imports"). One run:
//   1. read the file (UTF-8, comma or semicolon) and match its header row to
//      the template's columns
//   2. read every cell by its column's type
//   3. apply every row through the import's applyRow (the same lib functions
//      as the form) inside ONE transaction, each row in its own savepoint so
//      a bad row is undone and the rest are still checked
//   4. keep it only if this is the real import and nothing went wrong;
//      a preview is the same run, rolled back, so the two can't disagree
//      (scoped 2026-11-22: all rows or none, preview first)
//   5. record who imported what (import_runs, same transaction), then send
//      whatever the import queued (the summary emails)

const MAX_OUTCOMES_SHOWN = 500;

type ParsedFile =
  | { ok: true; rows: ImportRow[]; problems: ImportProblem[]; totalRows: number }
  | { ok: false; problems: ImportProblem[] };

function readFile(def: ImportDefinition, bytes: Uint8Array): ParsedFile {
  const decoded = decodeCsv(bytes);
  if (!decoded.ok) return { ok: false, problems: [{ row: null, column: null, message: decoded.error }] };
  const parsed = parseCsv(decoded.text);
  if (!parsed.ok) return { ok: false, problems: [{ row: null, column: null, message: parsed.error }] };
  const [header, ...dataRows] = parsed.rows;
  if (!header) return { ok: false, problems: [{ row: null, column: null, message: "The file is empty." }] };

  // Header → template column, by header text or key, ignoring case/spaces.
  const byName = new Map<string, ImportColumn>();
  for (const c of def.catalog.columns) {
    byName.set(normalizeHeader(c.header), c);
    byName.set(normalizeHeader(c.key), c);
  }
  const problems: ImportProblem[] = [];
  const positions: (ImportColumn | null)[] = [];
  const seen = new Set<string>();
  header.forEach((raw) => {
    const name = raw.trim();
    const column = byName.get(normalizeHeader(name)) ?? null;
    if (name === "") {
      positions.push(null);
    } else if (!column) {
      problems.push({ row: 1, column: name, message: `"${name}" isn't one of this template's columns (see the column guide)` });
      positions.push(null);
    } else if (seen.has(column.key)) {
      problems.push({ row: 1, column: column.header, message: `The "${column.header}" column appears twice` });
      positions.push(null);
    } else {
      seen.add(column.key);
      positions.push(column);
    }
  });
  for (const c of def.catalog.columns) {
    if (c.required === "always" && !seen.has(c.key)) {
      problems.push({ row: 1, column: c.header, message: `The "${c.header}" column is missing` });
    }
  }
  if (dataRows.length === 0) problems.push({ row: null, column: null, message: "The file has no rows below the header." });
  if (dataRows.length > IMPORT_MAX_ROWS) {
    problems.push({
      row: null,
      column: null,
      message: `The file has ${dataRows.length} rows; the limit is ${IMPORT_MAX_ROWS} per file. Split it into smaller files.`,
    });
  }
  if (problems.length > 0) return { ok: false, problems };

  // Cells, by type. A row with a bad cell is reported and not applied.
  const rows: ImportRow[] = [];
  const matchSeen = new Map<string, number>();
  const matchColumn = def.catalog.columns.find((c) => c.key === def.catalog.matchColumn);
  dataRows.forEach((cells, i) => {
    const number = i + 2;
    const values: Record<string, CellValue> = {};
    for (const c of def.catalog.columns) values[c.key] = null;
    let bad = false;
    cells.forEach((raw, pos) => {
      const column = positions[pos];
      if (!column) {
        if (pos >= positions.length && raw.trim() !== "") {
          problems.push({ row: number, column: null, message: "This row has more cells than the header has columns" });
          bad = true;
        }
        return;
      }
      const result = parseCell(unguardCell(raw), column);
      if (!result.ok) {
        problems.push({ row: number, column: column.header, message: result.error });
        bad = true;
      } else {
        values[column.key] = result.value;
      }
    });
    for (const c of def.catalog.columns) {
      if (c.required === "always" && values[c.key] === null && seen.has(c.key)) {
        problems.push({ row: number, column: c.header, message: `${c.header} is required` });
        bad = true;
      }
    }
    // The same record twice in one file would be added and then clash, or
    // be updated twice: reported on the later row.
    const match = values[def.catalog.matchColumn];
    if (matchColumn && (typeof match === "string" || typeof match === "number")) {
      const key = String(match).toLowerCase();
      const first = matchSeen.get(key);
      if (first !== undefined) {
        problems.push({ row: number, column: matchColumn.header, message: `Same ${matchColumn.header.toLowerCase()} as row ${first}` });
        bad = true;
      } else {
        matchSeen.set(key, number);
      }
    }
    if (!bad) rows.push({ number, values });
  });
  return { ok: true, rows, problems, totalRows: dataRows.length };
}

export async function runImport(
  def: ImportDefinition,
  file: { bytes: Uint8Array; fileName: string },
  session: SessionPayload,
  opts: { update: boolean; commit: boolean }
): Promise<ImportOutcome> {
  const outcome: ImportOutcome = {
    committed: false,
    fileName: file.fileName,
    totalRows: 0,
    added: 0,
    updated: 0,
    unchanged: 0,
    problems: [],
    warnings: [],
    preview: null,
    outcomes: [],
    resultFile: null,
  };

  const parsed = readFile(def, file.bytes);
  if (!parsed.ok) {
    outcome.problems = parsed.problems;
    return outcome;
  }
  outcome.problems = parsed.problems;
  outcome.totalRows = parsed.totalRows;

  const memo = new Map<string, Promise<unknown>>();
  const resultRows: ReportRow[] = [];
  // The row being applied's warnings: kept if it succeeds, dropped if not.
  let rowWarnings: ImportProblem[] = [];
  let currentRow = 0;
  const ctx: ImportRunContext = {
    session,
    isAdmin: isAdminLevel(session.role),
    actor: { id: session.uid, username: session.username },
    update: opts.update,
    commit: opts.commit,
    memo: <T>(key: string, load: () => Promise<T>) => {
      if (!memo.has(key)) memo.set(key, load());
      return memo.get(key) as Promise<T>;
    },
    addResultRow: (row) => resultRows.push(row),
    notify: (userId, item) => {
      const items = ctx.notifications.get(userId) ?? [];
      items.push(item);
      ctx.notifications.set(userId, items);
    },
    notifications: new Map(),
    warn: (column, message) => rowWarnings.push({ row: currentRow, column, message }),
    scratch: new Map(),
  };

  const applied: ImportRowOutcome[] = [];
  const committed = await runInTransaction(async () => {
    for (const row of parsed.rows) {
      currentRow = row.number;
      rowWarnings = [];
      try {
        const result = await withSavepoint(() => def.applyRow(row, ctx));
        applied.push({ row: row.number, ...result });
        outcome.warnings.push(...rowWarnings);
      } catch (err) {
        if (err instanceof ImportRowError) {
          outcome.problems.push({ row: row.number, column: err.column, message: err.message });
        } else {
          console.error(`import ${def.catalog.key}: row ${row.number} failed`, err);
          const message = err instanceof Error ? err.message : String(err);
          outcome.problems.push({ row: row.number, column: null, message: `Couldn't save this row: ${message}` });
        }
      }
    }
    const commit = opts.commit && outcome.problems.length === 0;
    if (commit) {
      await query(
        `INSERT INTO import_runs (import_type, file_name, update_existing, row_count, added_count, updated_count, imported_by, imported_by_username)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          def.catalog.key,
          file.fileName.slice(0, 200),
          opts.update,
          applied.length,
          applied.filter((a) => a.action === "add").length,
          applied.filter((a) => a.action === "update").length,
          session.uid,
          session.username,
        ]
      );
    }
    return { result: commit, commit };
  });

  outcome.committed = committed;
  outcome.problems.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));
  outcome.added = applied.filter((a) => a.action === "add").length;
  outcome.updated = applied.filter((a) => a.action === "update").length;
  outcome.unchanged = applied.filter((a) => a.action === "unchanged").length;
  outcome.outcomes = applied.slice(0, MAX_OUTCOMES_SHOWN);
  outcome.preview = def.previewOf?.(ctx) ?? null;

  if (committed) {
    if (def.resultFile && resultRows.length > 0) {
      outcome.resultFile = {
        fileName: def.resultFile.fileName,
        note: def.resultFile.note,
        csv: toCsv({ kind: "table", columns: def.resultFile.columns, rows: resultRows }),
      };
    }
    if (def.afterCommit) {
      // Saved already: a failure here (an email) mustn't report the import
      // as failed.
      await def.afterCommit(ctx).catch((err) => console.error(`import ${def.catalog.key}: after-save step failed`, err));
    }
  }
  return outcome;
}

// Admin-level see every import; everyone else sees their own.
export async function listImportHistory(session: SessionPayload, limit = 50): Promise<ImportHistoryRow[]> {
  const all = isAdminLevel(session.role);
  const res = await query<Omit<ImportHistoryRow, "imported_at"> & { imported_at: Date }>(
    `SELECT id, import_type, file_name, update_existing, row_count, added_count, updated_count,
            imported_by_username, imported_at
     FROM import_runs
     ${all ? "" : "WHERE imported_by = $2"}
     ORDER BY imported_at DESC, id DESC
     LIMIT $1`,
    all ? [limit] : [limit, session.uid]
  );
  return res.rows.map((r) => ({ ...r, imported_at: r.imported_at.toISOString() }));
}
