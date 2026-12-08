import { query, withTransaction } from "@/lib/db";
import { postGlChanges } from "@/lib/gl/postings";
import type { RecurringExpenseFrequency } from "@/lib/accountingDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";

export type RecurringIncomeRow = {
  id: number;
  description: string;
  category: string;
  amount: string; // numeric comes back as a string from pg
  currency: string;
  frequency: RecurringExpenseFrequency;
  next_run_date: string; // "YYYY-MM-DD"
  active: boolean;
  // 0.5.45: the ledger account each posted transaction gets.
  gl_account_id: number | null;
  // 0.5.65: the bank or cash account each posted transaction gets; null =
  // Bank — main.
  financial_account_id: number | null;
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  updated_at: Date;
};

const RECURRING_SELECT = `
  SELECT r.id, r.description, r.category, r.amount, r.currency, r.frequency, r.next_run_date, r.active, r.gl_account_id, r.financial_account_id,
         r.project_id, pr.name AS project_name, r.team_id, tm.name AS team_name,
         r.created_by, u.username AS created_by_username, r.created_at, r.updated_at
  FROM recurring_income r
  LEFT JOIN users u ON u.id = r.created_by
  LEFT JOIN projects pr ON pr.id = r.project_id
  LEFT JOIN teams tm ON tm.id = r.team_id
`;

// No other call site needs the full list (verified by grep —
// processRecurringIncome below runs its own due-rows query directly) —
// converts in place, no `...Page` sibling needed. v4 per-record narrowing
// (lib/orgScope.ts) — `scope` narrows which rows a plain Officer/Team
// Lead/Project Head sees; pass `{kind: "all"}` for Admin-level/Manager/
// Director.
export async function listRecurringIncome(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<RecurringIncomeRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = RECURRING_SELECT.replace(
    "FROM recurring_income r",
    ", COUNT(*) OVER() AS total_count FROM recurring_income r"
  );
  const scoped = scopeWhereClause(scope, "r", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<RecurringIncomeRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY r.next_run_date ASC, r.id DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

export async function getRecurringIncomeById(id: number): Promise<RecurringIncomeRow | null> {
  const res = await query<RecurringIncomeRow>(`${RECURRING_SELECT} WHERE r.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createRecurringIncome(input: {
  description: string;
  category: string;
  amount: number;
  currency: string;
  frequency: RecurringExpenseFrequency;
  nextRunDate: string;
  createdBy: number;
  // v4 per-record narrowing — no natural product/project link on this
  // table, so just an optional explicit tag; defaults to untagged
  // (Department-wide visible), same as every existing row. No picker UI
  // wired to these yet (deliberately deferred to a later phase).
  projectId?: number | null;
  teamId?: number | null;
  glAccountId?: number | null;
  financialAccountId?: number | null;
}): Promise<RecurringIncomeRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO recurring_income (description, category, amount, currency, frequency, next_run_date, created_by, project_id, team_id, gl_account_id, financial_account_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      input.description,
      input.category,
      input.amount,
      input.currency,
      input.frequency,
      input.nextRunDate,
      input.createdBy,
      input.projectId ?? null,
      input.teamId ?? null,
      input.glAccountId ?? null,
      input.financialAccountId ?? null,
    ]
  );
  const created = await getRecurringIncomeById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created recurring income");
  return created;
}

export async function updateRecurringIncome(
  id: number,
  input: {
    description: string;
    category: string;
    amount: number;
    currency: string;
    frequency: RecurringExpenseFrequency;
    nextRunDate: string;
    active: boolean;
    glAccountId: number | null;
    financialAccountId: number | null;
  }
): Promise<RecurringIncomeRow | null> {
  await query(
    `UPDATE recurring_income
     SET description = $1, category = $2, amount = $3, currency = $4, frequency = $5, next_run_date = $6, active = $7,
         gl_account_id = $9, financial_account_id = $10, updated_at = now()
     WHERE id = $8`,
    [
      input.description,
      input.category,
      input.amount,
      input.currency,
      input.frequency,
      input.nextRunDate,
      input.active,
      id,
      input.glAccountId,
      input.financialAccountId,
    ]
  );
  return getRecurringIncomeById(id);
}

export async function deleteRecurringIncome(id: number): Promise<void> {
  await query(`DELETE FROM recurring_income WHERE id = $1`, [id]);
}

const FREQUENCY_INTERVAL: Record<RecurringExpenseFrequency, string> = {
  weekly: "1 week",
  monthly: "1 month",
  quarterly: "3 months",
  yearly: "1 year",
};

// Mirrors lib/recurringExpenses.ts's processRecurringExpenses() — called
// from the same reminder-sweep cron. Income never goes through the
// expense-approval threshold, so this always posts 'approved' immediately.
export async function processRecurringIncome(): Promise<{ posted: number }> {
  const today = toMuscatDateInput(new Date());
  const due = await query<RecurringIncomeRow>(`${RECURRING_SELECT} WHERE r.active = true AND r.next_run_date <= $1`, [today]);

  // Per row, one transaction (0.4.59, v5 "Half-done and double-run writes"
  // item 3) — see processRecurringExpenses() for why: claim by advancing
  // the date only if it's still the one this sweep read, then post.
  let posted = 0;
  const postedIds: number[] = [];
  for (const r of due.rows) {
    const claimed = await withTransaction(async (client) => {
      const claim = await client.query<Pick<RecurringIncomeRow, "description" | "amount" | "currency" | "category" | "gl_account_id" | "financial_account_id">>(
        `UPDATE recurring_income SET next_run_date = next_run_date + ($1)::interval, updated_at = now()
         WHERE id = $2 AND active = true AND next_run_date = $3
         RETURNING description, amount, currency, category, gl_account_id, financial_account_id`,
        [FREQUENCY_INTERVAL[r.frequency], r.id, r.next_run_date]
      );
      const cur = claim.rows[0];
      if (!cur) return null;
      const tx = await client.query<{ id: number }>(
        `INSERT INTO accounting_transactions (date, description, amount, currency, type, category, recurring_income_id, status, gl_account_id, financial_account_id)
         VALUES ($1, $2, $3, $4, 'income', $5, $6, 'approved', $7, $8) RETURNING id`,
        [r.next_run_date, cur.description, cur.amount, cur.currency, cur.category, r.id, cur.gl_account_id, cur.financial_account_id]
      );
      return tx.rows[0].id;
    });
    if (claimed !== null) {
      posted++;
      postedIds.push(claimed);
    }
  }

  // Each posted occurrence goes to the journal too (lib/gl/postings.ts).
  await postGlChanges(postedIds.map((id) => ({ type: "transaction", id })));
  return { posted };
}
