import { query } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";

export type AuditEntityType =
  | "user"
  | "accounting_transaction"
  | "financial_account"
  | "payroll_run"
  | "employee_details";

export function isAuditEntityType(v: unknown): v is AuditEntityType {
  return (
    v === "user" ||
    v === "accounting_transaction" ||
    v === "financial_account" ||
    v === "payroll_run" ||
    v === "employee_details"
  );
}

export type AuditLogRow = {
  id: number;
  entity_type: AuditEntityType;
  entity_id: number;
  field: string;
  old_value: string | null;
  new_value: string | null;
  changed_by: number | null;
  changed_by_username: string | null;
  changed_at: Date;
};

// Best-effort by design — never throws. A logging hiccup must never fail
// an otherwise-successful business mutation (role change, transaction
// delete, salary update); same spirit as sendMailInBackground's
// fire-and-forget notification emails, except awaited so the row is
// reliably present before the response returns.
export async function insertAuditLog(entry: {
  entityType: AuditEntityType;
  entityId: number;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  actorId: number | null;
  actorUsername: string | null;
}): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_log (entity_type, entity_id, field, old_value, new_value, changed_by, changed_by_username)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [entry.entityType, entry.entityId, entry.field, entry.oldValue, entry.newValue, entry.actorId, entry.actorUsername]
    );
  } catch (err) {
    console.error(`audit log insert failed (${entry.entityType}#${entry.entityId}.${entry.field})`, err);
  }
}

function stringifyForAudit(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

// Diffs `fields` between two plain rows, inserting one row per field that
// actually changed (skips no-op fields entirely). `oldRow` may be `{}`
// (e.g. employee_details' first-ever upsert for a user — there is no
// prior row) — every field then logs as old=null, new=value, which is
// correct (a real "this was set for the first time" event).
export async function logFieldDiffs(
  entityType: AuditEntityType,
  entityId: number,
  oldRow: Record<string, unknown>,
  newRow: Record<string, unknown>,
  fields: string[],
  actorId: number | null,
  actorUsername: string | null
): Promise<void> {
  for (const field of fields) {
    const oldValue = stringifyForAudit(oldRow[field]);
    const newValue = stringifyForAudit(newRow[field]);
    if (oldValue === newValue) continue;
    await insertAuditLog({ entityType, entityId, field, oldValue, newValue, actorId, actorUsername });
  }
}

const AUDIT_SELECT = `
  SELECT id, entity_type, entity_id, field, old_value, new_value, changed_by, changed_by_username, changed_at
  FROM audit_log
`;

export async function listAuditLogPage(
  filters: { entityType?: AuditEntityType; from?: string; to?: string },
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<AuditLogRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.entityType) {
    params.push(filters.entityType);
    conditions.push(`entity_type = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    conditions.push(`changed_at >= $${params.length}::date`);
  }
  if (filters.to) {
    params.push(filters.to);
    conditions.push(`changed_at < $${params.length}::date + interval '1 day'`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(limit, offset);
  const res = await query<AuditLogRow & { total_count: string }>(
    `${AUDIT_SELECT.replace("FROM audit_log", ", COUNT(*) OVER() AS total_count FROM audit_log")}
     ${where}
     ORDER BY changed_at DESC, id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return fromWindowedRows(res.rows);
}
