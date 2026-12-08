import { query } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";

// Who opened or exported sensitive data (0.5.36; docs/erp-v6-roadmap.md
// "Access log for sensitive data"; table data_access_log in db/schema.sql).
// The change log (lib/auditLog.ts) records edits; this records reads:
//   kind "file"    a file opened through /api/files (lib/fileAccess.ts),
//                  and a refused attempt on a file that exists (allowed:
//                  false), a sign of someone trying links
//   kind "report"  a report downloaded from Reports or the Purchase orders
//                  page: its key, PDF or CSV, filters, rows, attachments
// Seen only by the Super Admin (app/(app)/data-access). Kept 2 years.

export const DATA_ACCESS_KINDS = ["file", "report"] as const;
export type DataAccessKind = (typeof DATA_ACCESS_KINDS)[number];

export function isDataAccessKind(v: unknown): v is DataAccessKind {
  return (DATA_ACCESS_KINDS as readonly unknown[]).includes(v);
}

export type DataAccessEntry = {
  kind: DataAccessKind;
  subject: string;
  recordId?: number | null;
  allowed?: boolean;
  details?: Record<string, unknown>;
};

export type DataAccessRow = {
  id: number;
  accessed_at: Date;
  user_id: number | null;
  username: string;
  kind: DataAccessKind;
  subject: string;
  record_id: number | null;
  allowed: boolean;
  details: Record<string, unknown>;
};

// Best-effort by design, like insertAuditLog: never throws, so a logging
// hiccup never blocks or breaks the download it records.
export async function recordDataAccess(actor: { uid: number; username: string }, entry: DataAccessEntry): Promise<void> {
  try {
    await query(
      `INSERT INTO data_access_log (user_id, username, kind, subject, record_id, allowed, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [actor.uid, actor.username, entry.kind, entry.subject, entry.recordId ?? null, entry.allowed ?? true, JSON.stringify(entry.details ?? {})]
    );
  } catch (err) {
    console.error(`data access log insert failed (${entry.kind} ${entry.subject})`, err);
  }
}

export type DataAccessFilters = {
  userId?: number;
  kind?: DataAccessKind;
  // "YYYY-MM-DD", both days included.
  from?: string;
  to?: string;
  // true: only refused attempts.
  refusedOnly?: boolean;
};

export async function listDataAccessPage(
  filters: DataAccessFilters,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<DataAccessRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const conditions: string[] = [];
  const params: unknown[] = [];
  const add = (clause: (n: number) => string, value: unknown) => {
    params.push(value);
    conditions.push(clause(params.length));
  };
  if (filters.userId) add((n) => `user_id = $${n}`, filters.userId);
  if (filters.kind) add((n) => `kind = $${n}`, filters.kind);
  if (filters.from) add((n) => `accessed_at >= $${n}::date`, filters.from);
  if (filters.to) add((n) => `accessed_at < $${n}::date + interval '1 day'`, filters.to);
  if (filters.refusedOnly) conditions.push("allowed = false");
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(limit, offset);
  const res = await query<DataAccessRow & { total_count: string }>(
    `SELECT id, accessed_at, user_id, username, kind, subject, record_id, allowed, details,
            COUNT(*) OVER() AS total_count
       FROM data_access_log
       ${where}
      ORDER BY accessed_at DESC, id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return fromWindowedRows(res.rows);
}

// Rows older than 2 years go (the daily cron). Returns how many.
export const DATA_ACCESS_RETENTION_DAYS = 730;

export async function deleteOldDataAccess(): Promise<number> {
  const res = await query(`DELETE FROM data_access_log WHERE accessed_at < now() - ($1 || ' days')::interval`, [
    String(DATA_ACCESS_RETENTION_DAYS),
  ]);
  return res.rowCount ?? 0;
}
