import type { PoolClient } from "pg";
import { query } from "@/lib/db";
import type { CapitalSource } from "@/lib/capitalDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";

export type CapitalEntryRow = {
  id: number;
  source: CapitalSource;
  amount: string; // numeric comes back as a string from pg
  currency: string;
  date: string; // "YYYY-MM-DD"
  description: string;
  // 0.5.64: the bank or cash account it came into; null = Bank — main.
  financial_account_id: number | null;
  financial_account_name: string | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
};

const CAPITAL_ENTRY_SELECT = `
  SELECT c.id, c.source, c.amount, c.currency, c.date, c.description,
         c.financial_account_id, fa.name AS financial_account_name,
         c.created_by, u.username AS created_by_username, c.created_at
  FROM capital_entries c
  LEFT JOIN users u ON u.id = c.created_by
  LEFT JOIN financial_accounts fa ON fa.id = c.financial_account_id
`;

export async function listCapitalEntries(): Promise<CapitalEntryRow[]> {
  const res = await query<CapitalEntryRow>(`${CAPITAL_ENTRY_SELECT} ORDER BY c.date DESC, c.id DESC`);
  return res.rows;
}

// Paginated sibling — used only by the Capital ledger's UI row list (via its
// API route). CapitalLedgerClient's own totalsByCurrency/blendedTotal
// aggregate tiles are computed over the *complete* unpaginated list (same
// hidden-consumer shape as TransactionsListClient's totals), so it keeps
// receiving whatever page.tsx gets from listCapitalEntries() above,
// threaded alongside this paginated slice.
export async function listCapitalEntriesPage(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<CapitalEntryRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = CAPITAL_ENTRY_SELECT.replace(
    "FROM capital_entries c",
    ", COUNT(*) OVER() AS total_count FROM capital_entries c"
  );
  const res = await query<CapitalEntryRow & { total_count: string }>(
    `${selectWithCount} ORDER BY c.date DESC, c.id DESC LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getCapitalEntryById(id: number): Promise<CapitalEntryRow | null> {
  const res = await query<CapitalEntryRow>(`${CAPITAL_ENTRY_SELECT} WHERE c.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Shared insert used both for manual entries (owner contributions, loans,
// grants, "other") and, as postCapitalEntry below, for the "one action,
// linked auto-posting" flow from investments/government support — mirroring
// postExpenseForPurchaseOrder() in lib/accounting.ts.
export type CapitalEntryInput = {
  source: CapitalSource;
  amount: number;
  currency: string;
  date: string;
  description: string;
  createdBy: number | null;
  // 0.5.64: the bank or cash account it came into (optional).
  financialAccountId?: number | null;
};

const INSERT_CAPITAL_ENTRY = `INSERT INTO capital_entries (source, amount, currency, date, description, created_by, financial_account_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`;
const capitalEntryParams = (input: CapitalEntryInput) => [
  input.source,
  input.amount,
  input.currency,
  input.date,
  input.description,
  input.createdBy,
  input.financialAccountId ?? null,
];

export async function createCapitalEntry(input: CapitalEntryInput): Promise<CapitalEntryRow> {
  const res = await query<{ id: number }>(INSERT_CAPITAL_ENTRY, capitalEntryParams(input));
  const created = await getCapitalEntryById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created capital entry");
  return created;
}

export async function deleteCapitalEntry(id: number): Promise<void> {
  await query(`DELETE FROM capital_entries WHERE id = $1`, [id]);
}

// Called by lib/investors.ts (on investment creation) and
// lib/governmentSupport.ts (on support-record creation), on their
// transaction client (0.4.60, v5 "Half-done and double-run writes" item 5):
// the capital entry and the record it backs commit together, so a failed
// record insert can't leave capital inflated by an entry with no investor or
// supporter behind it. Returns the new id for the caller to store.
export async function postCapitalEntry(client: PoolClient, input: CapitalEntryInput): Promise<number> {
  const res = await client.query<{ id: number }>(INSERT_CAPITAL_ENTRY, capitalEntryParams(input));
  return res.rows[0].id;
}
