import { query } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";

export type ExpenseBudgetRow = {
  id: number;
  category: string;
  period_start: string; // "YYYY-MM-DD"
  period_end: string;
  amount: string; // numeric comes back as a string from pg
  currency: string;
  actual: string; // live-computed, see the correlated subquery below
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
};

// "Actual" is the sum of *approved* expense transactions falling inside the
// budget's period, matching its category and currency. Pending/rejected
// expenses don't count yet, same as the Ledger's own totals. Computed live,
// never stored — same pattern as lib/capitalBudgets.ts.
const BUDGET_SELECT = `
  SELECT b.id, b.category, b.period_start, b.period_end, b.amount, b.currency,
         COALESCE((
           SELECT SUM(t.amount) FROM accounting_transactions t
           WHERE t.type = 'expense' AND t.status = 'approved' AND t.currency = b.currency
             AND t.category = b.category
             AND t.date >= b.period_start AND t.date <= b.period_end
         ), 0) AS actual,
         b.project_id, pr.name AS project_name, b.team_id, tm.name AS team_name,
         b.created_by, u.username AS created_by_username, b.created_at
  FROM expense_budgets b
  LEFT JOIN users u ON u.id = b.created_by
  LEFT JOIN projects pr ON pr.id = b.project_id
  LEFT JOIN teams tm ON tm.id = b.team_id
`;

// Optionally narrowed by the viewer's Team/Project scope (lib/orgScope.ts;
// 0.5.31): the Accounting page passes it, so a scoped viewer's browser never
// receives another team's budgets. Company-wide callers (financial
// statements, the Admin dashboard, the CEO page) keep the default, "all".
export async function listExpenseBudgets(scope: RecordScope = { kind: "all" }): Promise<ExpenseBudgetRow[]> {
  const scoped = scopeWhereClause(scope, "b", 1);
  const res = await query<ExpenseBudgetRow>(
    `${BUDGET_SELECT} ${scoped ? `WHERE ${scoped.clause}` : ""} ORDER BY b.period_start DESC, b.id DESC`,
    scoped ? scoped.params : []
  );
  return res.rows;
}

// Paginated sibling — used only by the Expense budgets sub-tab's UI row
// list (via its API route). ExpenseBudgetsClient's own
// totalsByCurrency/blended aggregate tiles are computed over the *complete*
// unpaginated list (same hidden-consumer shape as TransactionsListClient's
// totals), so it keeps receiving whatever page.tsx gets from
// listExpenseBudgets() above, threaded alongside this paginated slice. v4
// per-record narrowing (lib/orgScope.ts) — `scope` narrows which budgets a
// plain Officer/Team Lead/Project Head sees; pass `{kind: "all"}` for
// Admin-level/Manager/Director.
export async function listExpenseBudgetsPage(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<ExpenseBudgetRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = BUDGET_SELECT.replace(
    "FROM expense_budgets b",
    ", COUNT(*) OVER() AS total_count FROM expense_budgets b"
  );
  const scoped = scopeWhereClause(scope, "b", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<ExpenseBudgetRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY b.period_start DESC, b.id DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

export async function getExpenseBudgetById(id: number): Promise<ExpenseBudgetRow | null> {
  const res = await query<ExpenseBudgetRow>(`${BUDGET_SELECT} WHERE b.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createExpenseBudget(input: {
  category: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
  currency: string;
  createdBy: number;
  // v4 per-record narrowing — no natural product/project link on this
  // table, so just an optional explicit tag; defaults to untagged
  // (Department-wide visible), same as every existing row. No picker UI
  // wired to these yet (deliberately deferred to a later phase).
  projectId?: number | null;
  teamId?: number | null;
}): Promise<ExpenseBudgetRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO expense_budgets (category, period_start, period_end, amount, currency, created_by, project_id, team_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      input.category,
      input.periodStart,
      input.periodEnd,
      input.amount,
      input.currency,
      input.createdBy,
      input.projectId ?? null,
      input.teamId ?? null,
    ]
  );
  const created = await getExpenseBudgetById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created expense budget");
  return created;
}

export async function updateExpenseBudget(
  id: number,
  input: { category: string; periodStart: string; periodEnd: string; amount: number; currency: string }
): Promise<ExpenseBudgetRow | null> {
  await query(
    `UPDATE expense_budgets SET category = $1, period_start = $2, period_end = $3, amount = $4, currency = $5 WHERE id = $6`,
    [input.category, input.periodStart, input.periodEnd, input.amount, input.currency, id]
  );
  return getExpenseBudgetById(id);
}

export async function deleteExpenseBudget(id: number): Promise<void> {
  await query(`DELETE FROM expense_budgets WHERE id = $1`, [id]);
}
