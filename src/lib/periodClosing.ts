import { query } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";

export type ClosedPeriodRow = {
  id: number;
  period_start: string; // "YYYY-MM-DD"
  period_end: string;
  label: string;
  closed_by: number | null;
  closed_by_username: string | null;
  closed_at: Date;
  reopened_by: number | null;
  reopened_by_username: string | null;
  reopened_at: Date | null;
};

const PERIOD_SELECT = `
  SELECT p.id, p.period_start, p.period_end, p.label,
         p.closed_by, cu.username AS closed_by_username, p.closed_at,
         p.reopened_by, ru.username AS reopened_by_username, p.reopened_at
  FROM closed_periods p
  LEFT JOIN users cu ON cu.id = p.closed_by
  LEFT JOIN users ru ON ru.id = p.reopened_by
`;

// No other call site needs the full list (verified by grep —
// isDateInClosedPeriod below runs its own targeted query directly) —
// converts in place, no `...Page` sibling needed.
export async function listClosedPeriods(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<ClosedPeriodRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = PERIOD_SELECT.replace(
    "FROM closed_periods p",
    ", COUNT(*) OVER() AS total_count FROM closed_periods p"
  );
  const res = await query<ClosedPeriodRow & { total_count: string }>(
    `${selectWithCount} ORDER BY p.period_start DESC, p.id DESC LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getClosedPeriodById(id: number): Promise<ClosedPeriodRow | null> {
  const res = await query<ClosedPeriodRow>(`${PERIOD_SELECT} WHERE p.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function closePeriod(input: {
  periodStart: string;
  periodEnd: string;
  label: string;
  closedBy: number;
}): Promise<ClosedPeriodRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO closed_periods (period_start, period_end, label, closed_by) VALUES ($1, $2, $3, $4) RETURNING id`,
    [input.periodStart, input.periodEnd, input.label, input.closedBy]
  );
  const created = await getClosedPeriodById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created closed period");
  return created;
}

// Super-Admin-only, enforced by the caller (API route) — mirrors the
// Settings page's existing Super-Admin-only gate. Keeps the row (rather
// than deleting it) so the closing history stays auditable.
export async function reopenPeriod(id: number, reopenedBy: number): Promise<ClosedPeriodRow | null> {
  await query(`UPDATE closed_periods SET reopened_by = $1, reopened_at = now() WHERE id = $2`, [reopenedBy, id]);
  return getClosedPeriodById(id);
}

// The answer every money form gives for a date a closed period covers
// (0.5.67): before, only transactions checked, and the other forms saved a
// record whose ledger posting then failed and waited, out of the books
// (docs/erp-v6-roadmap.md, "closed periods are only checked for manual
// transactions").
export const CLOSED_PERIOD_MESSAGE =
  "This date falls inside a closed accounting period. Reopen the period first, or choose a later date.";

// CLOSED_PERIOD_MESSAGE when `date` (YYYY-MM-DD) is inside a closed
// period, else null. A missing or malformed date is left to the route's own
// checks.
export async function closedPeriodError(date: string | null | undefined): Promise<string | null> {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return (await isDateInClosedPeriod(date)) ? CLOSED_PERIOD_MESSAGE : null;
}

// Used by lib/accounting.ts to block creating/deleting a transaction dated
// inside a still-closed period.
export async function isDateInClosedPeriod(date: string): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM closed_periods WHERE reopened_at IS NULL AND period_start <= $1 AND period_end >= $1 LIMIT 1`,
    [date]
  );
  return res.rows.length > 0;
}

// The same "still closed" test as isDateInClosedPeriod(), for a row aliased
// `alias` with a `date` column (moved here from lib/accounting.ts in 0.5.88,
// for lib/approvals.ts too).
export const inClosedPeriodSql = (alias: string) =>
  `EXISTS (SELECT 1 FROM closed_periods cp
           WHERE cp.reopened_at IS NULL AND cp.period_start <= ${alias}.date AND cp.period_end >= ${alias}.date)`;
