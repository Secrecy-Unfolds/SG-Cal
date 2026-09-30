import { query } from "@/lib/db";
import type { FinancialAccountType } from "@/lib/accountingDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { insertAuditLog, logFieldDiffs } from "@/lib/auditLog";

export type FinancialAccountRow = {
  id: number;
  name: string;
  account_type: FinancialAccountType;
  currency: string;
  balance: string; // live-computed, see the correlated subquery below
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
};

// Balance = sum of *approved* income minus approved expense for
// transactions linked to this account — computed live, never stored, same
// "compute live, never store" pattern used throughout v2. Only counts
// transactions whose own currency matches the account's (an account linked
// to a mismatched-currency transaction is a data-entry mistake, not
// something to silently convert).
const ACCOUNT_SELECT = `
  SELECT a.id, a.name, a.account_type, a.currency,
         COALESCE((
           SELECT SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END)
           FROM accounting_transactions t
           WHERE t.financial_account_id = a.id AND t.status = 'approved' AND t.currency = a.currency
         ), 0) AS balance,
         a.created_by, u.username AS created_by_username, a.created_at
  FROM financial_accounts a
  LEFT JOIN users u ON u.id = a.created_by
`;

export async function listFinancialAccounts(): Promise<FinancialAccountRow[]> {
  const res = await query<FinancialAccountRow>(`${ACCOUNT_SELECT} ORDER BY a.name`);
  return res.rows;
}

// Paginated sibling — used only by the Accounts sub-tab's UI table (via its
// API route). financialStatements.ts's computeBalanceSummary() and the
// Ledger's own Add Transaction / Add Budget account dropdowns need the
// complete unpaginated list, so they keep calling listFinancialAccounts()
// above.
export async function listFinancialAccountsPage(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<FinancialAccountRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = ACCOUNT_SELECT.replace(
    "FROM financial_accounts a",
    ", COUNT(*) OVER() AS total_count FROM financial_accounts a"
  );
  const res = await query<FinancialAccountRow & { total_count: string }>(
    `${selectWithCount} ORDER BY a.name LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getFinancialAccountById(id: number): Promise<FinancialAccountRow | null> {
  const res = await query<FinancialAccountRow>(`${ACCOUNT_SELECT} WHERE a.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createFinancialAccount(input: {
  name: string;
  accountType: FinancialAccountType;
  currency: string;
  createdBy: number;
  createdByUsername: string;
}): Promise<FinancialAccountRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO financial_accounts (name, account_type, currency, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
    [input.name, input.accountType, input.currency, input.createdBy]
  );
  const created = await getFinancialAccountById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created financial account");
  await insertAuditLog({
    entityType: "financial_account",
    entityId: created.id,
    field: "created",
    oldValue: null,
    newValue: `name=${created.name}; type=${created.account_type}; currency=${created.currency}`,
    actorId: input.createdBy,
    actorUsername: input.createdByUsername,
  });
  return created;
}

export async function updateFinancialAccount(
  id: number,
  input: { name: string; accountType: FinancialAccountType; currency: string },
  actor: { id: number; username: string }
): Promise<FinancialAccountRow | null> {
  const before = await getFinancialAccountById(id);
  await query(`UPDATE financial_accounts SET name = $1, account_type = $2, currency = $3 WHERE id = $4`, [
    input.name,
    input.accountType,
    input.currency,
    id,
  ]);
  if (before) {
    await logFieldDiffs(
      "financial_account",
      id,
      { name: before.name, account_type: before.account_type, currency: before.currency },
      { name: input.name, account_type: input.accountType, currency: input.currency },
      ["name", "account_type", "currency"],
      actor.id,
      actor.username
    );
  }
  return getFinancialAccountById(id);
}

// Transactions linked to this account keep their link cleared (ON DELETE
// SET NULL on accounting_transactions.financial_account_id) — deleting an
// account never deletes ledger history.
export async function deleteFinancialAccount(id: number, actor: { id: number; username: string }): Promise<void> {
  const existing = await getFinancialAccountById(id);
  await query(`DELETE FROM financial_accounts WHERE id = $1`, [id]);
  if (existing) {
    await insertAuditLog({
      entityType: "financial_account",
      entityId: id,
      field: "deleted",
      oldValue: `name=${existing.name}; type=${existing.account_type}; currency=${existing.currency}`,
      newValue: null,
      actorId: actor.id,
      actorUsername: actor.username,
    });
  }
}
