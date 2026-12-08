import { query, withTransaction } from "@/lib/db";
import { postGlChanges } from "@/lib/gl/postings";
import type { RecurringExpenseFrequency } from "@/lib/accountingDisplay";
import { toMuscatDateInput } from "@/lib/time";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";

export type RecurringExpenseRow = {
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
  FROM recurring_expenses r
  LEFT JOIN users u ON u.id = r.created_by
  LEFT JOIN projects pr ON pr.id = r.project_id
  LEFT JOIN teams tm ON tm.id = r.team_id
`;

// No other call site needs the full list (verified by grep —
// processRecurringExpenses below runs its own due-rows query directly) —
// converts in place, no `...Page` sibling needed. v4 per-record narrowing
// (lib/orgScope.ts) — `scope` narrows which rows a plain Officer/Team
// Lead/Project Head sees; pass `{kind: "all"}` for Admin-level/Manager/
// Director.
export async function listRecurringExpenses(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<RecurringExpenseRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = RECURRING_SELECT.replace(
    "FROM recurring_expenses r",
    ", COUNT(*) OVER() AS total_count FROM recurring_expenses r"
  );
  const scoped = scopeWhereClause(scope, "r", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<RecurringExpenseRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY r.next_run_date ASC, r.id DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

export async function getRecurringExpenseById(id: number): Promise<RecurringExpenseRow | null> {
  const res = await query<RecurringExpenseRow>(`${RECURRING_SELECT} WHERE r.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createRecurringExpense(input: {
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
}): Promise<RecurringExpenseRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO recurring_expenses (description, category, amount, currency, frequency, next_run_date, created_by, project_id, team_id, gl_account_id, financial_account_id)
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
  const created = await getRecurringExpenseById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created recurring expense");
  return created;
}

export async function updateRecurringExpense(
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
): Promise<RecurringExpenseRow | null> {
  await query(
    `UPDATE recurring_expenses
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
  return getRecurringExpenseById(id);
}

export async function deleteRecurringExpense(id: number): Promise<void> {
  await query(`DELETE FROM recurring_expenses WHERE id = $1`, [id]);
}

const FREQUENCY_INTERVAL: Record<RecurringExpenseFrequency, string> = {
  weekly: "1 week",
  monthly: "1 month",
  quarterly: "3 months",
  yearly: "1 year",
};

// Called from the reminder-sweep cron (polled every 10-15 min) — posts one
// accounting_transactions row per due recurring expense and advances
// next_run_date by one period. Posts as 'approved' immediately: a recurring
// expense was already set up by an Admin-level account ahead of time, same
// trust level as a received PO or a run payroll, not a fresh manual entry
// subject to the approval-threshold check. Only advances one period per
// sweep call — if a row falls further behind (e.g. the app was down a
// while), it self-heals over the next few sweeps rather than replaying a
// long backlog of missed occurrences at once.
export async function processRecurringExpenses(): Promise<{ posted: number }> {
  const today = toMuscatDateInput(new Date());
  const due = await query<RecurringExpenseRow>(
    `${RECURRING_SELECT} WHERE r.active = true AND r.next_run_date <= $1`,
    [today]
  );

  //
  // Per row, one transaction (0.4.59, v5 "Half-done and double-run writes"
  // item 3). The UPDATE claims the occurrence first: it advances the date
  // only if it's still the date this sweep read, so a second sweep running
  // at the same time (a scheduler retry after a timeout, a manual hit on
  // the URL) waits on the row lock, then matches nothing and posts nothing.
  // The posting is inside the same transaction, so a failed insert also
  // un-advances the date — the next sweep retries it, instead of the old
  // "posted, but the advance failed → posted again next sweep". Posts the
  // row's values as they stand at the claim (RETURNING), not the earlier read.
  let posted = 0;
  const postedIds: number[] = [];
  for (const r of due.rows) {
    const claimed = await withTransaction(async (client) => {
      const claim = await client.query<Pick<RecurringExpenseRow, "description" | "amount" | "currency" | "category" | "gl_account_id" | "financial_account_id">>(
        `UPDATE recurring_expenses
         SET next_run_date = next_run_date + ($1)::interval, updated_at = now()
         WHERE id = $2 AND active = true AND next_run_date = $3
         RETURNING description, amount, currency, category, gl_account_id, financial_account_id`,
        [FREQUENCY_INTERVAL[r.frequency], r.id, r.next_run_date]
      );
      const cur = claim.rows[0];
      if (!cur) return null;
      const tx = await client.query<{ id: number }>(
        `INSERT INTO accounting_transactions (date, description, amount, currency, type, category, recurring_expense_id, status, gl_account_id, financial_account_id)
         VALUES ($1, $2, $3, $4, 'expense', $5, $6, 'approved', $7, $8) RETURNING id`,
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
