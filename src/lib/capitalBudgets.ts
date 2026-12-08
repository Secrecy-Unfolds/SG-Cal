import { query } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { getProductById } from "@/lib/procurement";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";

export type CapitalBudgetRow = {
  id: number;
  label: string;
  period_start: string; // "YYYY-MM-DD"
  period_end: string;
  product_id: number | null;
  product_name: string | null;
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
// budget's period and matching its currency — scoped to the budget's
// product (via the transaction's linked purchase order) when product_id is
// set, or org-wide when it isn't. Pending/rejected expenses don't count yet
// — see the Expense management approval workflow. Computed live in the
// query, never stored — same "compute live, never store" pattern as
// Procurement's "Capital needed".
const BUDGET_SELECT = `
  SELECT b.id, b.label, b.period_start, b.period_end, b.product_id, p.name AS product_name,
         b.amount, b.currency,
         COALESCE((
           SELECT SUM(t.amount) FROM accounting_transactions t
           LEFT JOIN purchase_orders po ON po.id = t.purchase_order_id
           WHERE t.type = 'expense' AND t.status = 'approved' AND t.currency = b.currency
             AND t.date >= b.period_start AND t.date <= b.period_end
             AND (b.product_id IS NULL OR po.product_id = b.product_id)
         ), 0) AS actual,
         b.project_id, pr.name AS project_name, b.team_id, tm.name AS team_name,
         b.created_by, u.username AS created_by_username, b.created_at
  FROM capital_budgets b
  LEFT JOIN procurement_products p ON p.id = b.product_id
  LEFT JOIN users u ON u.id = b.created_by
  LEFT JOIN projects pr ON pr.id = b.project_id
  LEFT JOIN teams tm ON tm.id = b.team_id
`;

// Optionally narrowed by the viewer's Team/Project scope (lib/orgScope.ts;
// 0.5.31): the Accounting page passes it, so a scoped viewer's browser never
// receives another team's budgets. Company-wide callers (financial
// statements, the Admin dashboard, the CEO page) keep the default, "all".
export async function listCapitalBudgets(scope: RecordScope = { kind: "all" }): Promise<CapitalBudgetRow[]> {
  const scoped = scopeWhereClause(scope, "b", 1);
  const res = await query<CapitalBudgetRow>(
    `${BUDGET_SELECT} ${scoped ? `WHERE ${scoped.clause}` : ""} ORDER BY b.period_start DESC, b.id DESC`,
    scoped ? scoped.params : []
  );
  return res.rows;
}

// Paginated sibling — used only by the Budgets sub-tab's UI row list (via
// its API route). CapitalBudgetsClient's own totalsByCurrency/blended
// aggregate tiles are computed over the *complete* unpaginated list (same
// hidden-consumer shape as TransactionsListClient's totals), so it keeps
// receiving whatever page.tsx gets from listCapitalBudgets() above,
// threaded alongside this paginated slice. v4 per-record narrowing
// (lib/orgScope.ts) — `scope` narrows which budgets a plain Officer/Team
// Lead/Project Head sees; pass `{kind: "all"}` for Admin-level/Manager/
// Director.
export async function listCapitalBudgetsPage(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<CapitalBudgetRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = BUDGET_SELECT.replace(
    "FROM capital_budgets b",
    ", COUNT(*) OVER() AS total_count FROM capital_budgets b"
  );
  const scoped = scopeWhereClause(scope, "b", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<CapitalBudgetRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY b.period_start DESC, b.id DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

export async function getCapitalBudgetById(id: number): Promise<CapitalBudgetRow | null> {
  const res = await query<CapitalBudgetRow>(`${BUDGET_SELECT} WHERE b.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createCapitalBudget(input: {
  label: string;
  periodStart: string;
  periodEnd: string;
  productId: number | null;
  amount: number;
  currency: string;
  createdBy: number;
  // v4 per-record narrowing — same precedent as
  // createPurchaseOrderFromProduct(): defaults from the chosen product's own
  // project_id when not explicitly given (still overridable/clearable once
  // the picker UI lands — a separate, later phase). Team is optional even
  // then, same as a Purchase Order.
  projectId?: number | null;
  teamId?: number | null;
}): Promise<CapitalBudgetRow> {
  let projectId = input.projectId;
  if (projectId === undefined) {
    const product = input.productId !== null ? await getProductById(input.productId) : null;
    projectId = product?.project_id ?? null;
  }
  const res = await query<{ id: number }>(
    `INSERT INTO capital_budgets (label, period_start, period_end, product_id, amount, currency, created_by, project_id, team_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [
      input.label,
      input.periodStart,
      input.periodEnd,
      input.productId,
      input.amount,
      input.currency,
      input.createdBy,
      projectId,
      input.teamId ?? null,
    ]
  );
  const created = await getCapitalBudgetById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created capital budget");
  return created;
}

export async function updateCapitalBudget(
  id: number,
  input: { label: string; periodStart: string; periodEnd: string; productId: number | null; amount: number; currency: string }
): Promise<CapitalBudgetRow | null> {
  await query(
    `UPDATE capital_budgets SET label = $1, period_start = $2, period_end = $3, product_id = $4, amount = $5, currency = $6
     WHERE id = $7`,
    [input.label, input.periodStart, input.periodEnd, input.productId, input.amount, input.currency, id]
  );
  return getCapitalBudgetById(id);
}

export async function deleteCapitalBudget(id: number): Promise<void> {
  await query(`DELETE FROM capital_budgets WHERE id = $1`, [id]);
}
