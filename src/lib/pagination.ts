// Server-side pagination (v4, docs/structural-fixes.md). Every converted
// listX() function returns this shape instead of a bare array.

export const DEFAULT_PAGE_SIZE = 20;

export type PaginatedResult<T> = { rows: T[]; total: number };

// Every converted SELECT adds `, COUNT(*) OVER() AS total_count` — one
// round-trip instead of a separate COUNT query. Composes safely with the
// json_agg correlated subqueries some of these SELECTs already have, since
// a window function with no PARTITION BY reads the pre-LIMIT row set
// independently of per-row scalar subqueries. This strips that bookkeeping
// column back off and reads the total from row 0 (0 when the page is
// empty, e.g. offset past the end after a delete elsewhere).
export function fromWindowedRows<T extends { total_count: string | number }>(
  rows: T[]
): PaginatedResult<Omit<T, "total_count">> {
  const total = rows.length > 0 ? Number(rows[0].total_count) : 0;
  return { rows: rows.map(({ total_count, ...rest }) => rest), total };
}

export function toLimitOffset(page: number, pageSize: number) {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safePageSize = Math.min(200, Math.max(1, Math.floor(pageSize) || DEFAULT_PAGE_SIZE));
  return { limit: safePageSize, offset: (safePage - 1) * safePageSize };
}
