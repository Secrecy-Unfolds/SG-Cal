import { query, withTransaction } from "@/lib/db";
import { toMuscatDateInput } from "@/lib/time";
import { listEmployeesWithDetails } from "@/lib/hr";
import type { UserRole } from "@/lib/users";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import { convertToBaseForDate } from "@/lib/currencyDisplay";
import { vatAmountFor } from "@/lib/accountingDisplay";
import { cancelWaitingSteps, insertSteps, planSteps } from "@/lib/approvals";
import type { PlannedStep } from "@/lib/approvalsDisplay";
import { inClosedPeriodSql, isDateInClosedPeriod } from "@/lib/periodClosing";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { insertAuditLog, logFieldDiffs } from "@/lib/auditLog";
import { resolveDepartmentId, scopeWhereClause, type RecordScope } from "@/lib/orgScope";

// Single source of truth lives in accountingDisplay.ts (client-safe — no
// server-only imports), so client components can use it directly without
// pulling in `pg`.
export type { TransactionStatus } from "@/lib/accountingDisplay";
export {
  EXPENSE_APPROVAL_THRESHOLD,
  TRANSACTION_STATUS_LABELS,
  TRANSACTION_STATUS_BADGE_CLASS,
  isTransactionStatus,
} from "@/lib/accountingDisplay";
import type { TransactionStatus } from "@/lib/accountingDisplay";
import { deleteStoredFile } from "@/lib/privateBlob";
import { fileHref } from "@/lib/storedFiles";
import { postGlChanges } from "@/lib/gl/postings";
import { bankAccountCurrency } from "@/lib/financialAccounts";

export type TransactionType = "income" | "expense";

export function isTransactionType(value: unknown): value is TransactionType {
  return value === "income" || value === "expense";
}

export type AccountingTransactionRow = {
  id: number;
  date: string; // "YYYY-MM-DD"
  description: string;
  amount: string; // numeric comes back as a string from pg
  currency: string;
  type: TransactionType;
  category: string;
  purchase_order_id: number | null;
  payroll_run_id: number | null;
  recurring_expense_id: number | null;
  recurring_income_id: number | null;
  // 0.5.69: the customer invoice this payment is towards (A4 part 1).
  customer_invoice_id: number | null;
  financial_account_id: number | null;
  financial_account_name: string | null;
  // The real storage address on the server; in the browser only ever the
  // checked link or null (transactionsForBrowser below, 0.5.37).
  attachment_url: string | null;
  taxable: boolean;
  vat_rate: string | null; // numeric comes back as a string from pg
  vat_amount: string | null;
  status: TransactionStatus;
  decided_by: number | null;
  decided_by_username: string | null;
  decided_at: Date | null;
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  // Org-hierarchy dashboard redesign — the department this transaction is
  // attributed to (derived from project/team when either is set, else the
  // explicit value picked at creation; null means "unattributed", a
  // record created before this column existed and never tagged since).
  department_id: number | null;
  department_name: string | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  // Dated inside a still-closed period (lib/periodClosing.ts) — computed
  // live, so reopening the period clears it. Drives the Decide dialog's
  // blocked Approve and the "Move to open period" action (0.4.54).
  in_closed_period: boolean;
  // 0.5.88 (F6): a pending expense's current approval step, "manager:name"
  // or "executive:"; null when nothing is waiting.
  approval_waiting?: string | null;
};


const TRANSACTION_SELECT = `
  SELECT t.id, t.date, t.description, t.amount, t.currency, t.type, t.category,
         t.purchase_order_id, t.payroll_run_id, t.recurring_expense_id, t.recurring_income_id, t.customer_invoice_id,
         t.financial_account_id, fa.name AS financial_account_name,
         t.attachment_url, t.taxable, t.vat_rate, t.vat_amount, t.status,
         t.decided_by, du.username AS decided_by_username, t.decided_at,
         t.project_id, pr.name AS project_name, t.team_id, tm.name AS team_name,
         t.department_id, dept.name AS department_name,
         t.created_by, u.username AS created_by_username, t.created_at,
         ${inClosedPeriodSql("t")} AS in_closed_period,
         (SELECT s.kind || ':' || COALESCE(au.username, '') FROM approval_steps s LEFT JOIN users au ON au.id = s.approver_id
          WHERE s.document_type = 'expense' AND s.document_id = t.id AND s.status = 'waiting'
          ORDER BY s.step_no LIMIT 1) AS approval_waiting
  FROM accounting_transactions t
  LEFT JOIN users u ON u.id = t.created_by
  LEFT JOIN users du ON du.id = t.decided_by
  LEFT JOIN financial_accounts fa ON fa.id = t.financial_account_id
  LEFT JOIN projects pr ON pr.id = t.project_id
  LEFT JOIN teams tm ON tm.id = t.team_id
  LEFT JOIN departments dept ON dept.id = t.department_id
`;

// Optionally narrowed by the viewer's Team/Project scope (lib/orgScope.ts;
// 0.5.31): the Accounting page passes it, so a scoped viewer's browser never
// receives another team's transactions. Company-wide callers (financial
// statements, the Admin dashboard, the CEO page) keep the default, "all".
export async function listTransactions(scope: RecordScope = { kind: "all" }): Promise<AccountingTransactionRow[]> {
  const scoped = scopeWhereClause(scope, "t", 1);
  const res = await query<AccountingTransactionRow>(
    `${TRANSACTION_SELECT} ${scoped ? `WHERE ${scoped.clause}` : ""} ORDER BY t.date DESC, t.id DESC`,
    scoped ? scoped.params : []
  );
  return res.rows;
}

// Paginated sibling — used only by the Ledger's UI table (via its API
// route). Dashboard stats, financial statements, and payroll all need the
// complete unpaginated list, so they keep calling listTransactions() above.
// v4 per-record narrowing (lib/orgScope.ts) — `scope` narrows which
// transactions a plain Officer/Team Lead/Project Head sees in the Ledger;
// pass `{kind: "all"}` for Admin-level/Manager/Director.
export async function listTransactionsPage(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<AccountingTransactionRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = TRANSACTION_SELECT.replace(
    "FROM accounting_transactions",
    ", COUNT(*) OVER() AS total_count FROM accounting_transactions"
  );
  const scoped = scopeWhereClause(scope, "t", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<AccountingTransactionRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY t.date DESC, t.id DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

// v6 Reports page, "Ledger" (lib/reports/ledgerReport.ts): the transactions
// this viewer's Ledger lists (the same RecordScope), dated inside [from, to],
// narrowed by the report's filters. Oldest first, as a ledger reads.
export async function listTransactionsForReport(
  scope: RecordScope,
  filters: {
    from: string;
    to: string;
    type: TransactionType | null;
    status: TransactionStatus | null;
    departmentId: number | null;
  }
): Promise<AccountingTransactionRow[]> {
  const params: unknown[] = [filters.from, filters.to];
  const where = ["t.date >= $1::date", "t.date <= $2::date"];
  const scoped = scopeWhereClause(scope, "t", 3);
  if (scoped) {
    where.push(`(${scoped.clause})`);
    params.push(...scoped.params);
  }
  const add = (clause: (n: number) => string, value: unknown) => {
    params.push(value);
    where.push(clause(params.length));
  };
  if (filters.type) add((n) => `t.type = $${n}`, filters.type);
  if (filters.status) add((n) => `t.status = $${n}`, filters.status);
  if (filters.departmentId) add((n) => `t.department_id = $${n}`, filters.departmentId);
  const res = await query<AccountingTransactionRow>(
    `${TRANSACTION_SELECT} WHERE ${where.join(" AND ")} ORDER BY t.date ASC, t.id ASC`,
    params
  );
  return res.rows;
}

// v6 Reports page, "Payroll" (lib/reports/payrollReport.ts): each payroll run
// whose month falls in [from, to], with the salaries it posted. runPayroll()
// posts one expense per employee described "Salary — <username>", so that
// text is how a salary line finds its person (their name and Department, if
// the username still exists). Callers decide who may see the per-person lines.
export type PayrollReportLine = {
  run_id: number;
  run_month: string;
  run_by_username: string | null;
  description: string;
  amount: string;
  currency: string;
  employee_username: string | null;
  employee_name: string | null;
  department_name: string | null;
};

export async function listPayrollLinesForReport(from: string, to: string): Promise<{
  runs: PayrollRunRow[];
  lines: PayrollReportLine[];
}> {
  const [runs, lines] = await Promise.all([
    query<PayrollRunRow>(
      `${PAYROLL_RUN_SELECT} WHERE r.run_month >= $1::date AND r.run_month <= $2::date ORDER BY r.run_month ASC`,
      [from, to]
    ),
    query<PayrollReportLine>(
      `SELECT r.id AS run_id, r.run_month, ru.username AS run_by_username,
              t.description, t.amount, t.currency,
              pu.username AS employee_username, NULLIF(pu.name, '') AS employee_name, d.name AS department_name
       FROM payroll_runs r
       JOIN accounting_transactions t ON t.payroll_run_id = r.id
       LEFT JOIN users ru ON ru.id = r.run_by
       LEFT JOIN users pu ON t.description = 'Salary — ' || pu.username
       LEFT JOIN employee_details ed ON ed.user_id = pu.id
       LEFT JOIN departments d ON d.id = ed.department_id
       WHERE r.run_month >= $1::date AND r.run_month <= $2::date
       ORDER BY r.run_month ASC, t.description ASC`,
      [from, to]
    ),
  ]);
  return { runs: runs.rows, lines: lines.rows };
}

// Organization structure Phase 4: a department "accounting" viewer (not
// Admin-level) can see the Ledger — but a payroll run auto-posts one
// transaction per paid employee with `description = "Salary — {username}"`
// (see runPayroll below), which pairs a named employee with their exact
// salary. That's the same per-employee sensitivity Phase 5 carved out of
// HR's Employees tab. Strip just the name for a non-admin viewer; leave
// date/amount/currency/category alone so the ledger's real totals (which a
// department accounting viewer legitimately needs) stay accurate.
export function redactPayrollTransactionsForViewer(
  rows: AccountingTransactionRow[],
  isAdmin: boolean
): AccountingTransactionRow[] {
  if (isAdmin) return rows;
  return rows.map((t) => (t.payroll_run_id !== null ? { ...t, description: "Payroll (employee detail hidden)" } : t));
}

// The receipt's storage address never reaches the browser (0.5.37): a Blob
// address opens for anyone holding it. Apply this wherever transaction rows
// leave the server — handed to a client component or returned by an API
// route. A receipt becomes the app's checked link
// (/api/files/transaction-receipt/<id>, lib/fileAccess.ts), so the Ledger's
// "Attachment" link still shows; no receipt stays null. Server-only uses
// (deleting the file, serving it, statements) keep the real rows.
export function transactionForBrowser(t: AccountingTransactionRow): AccountingTransactionRow {
  return t.attachment_url ? { ...t, attachment_url: fileHref("transaction-receipt", t.id) } : t;
}

export function transactionsForBrowser(rows: AccountingTransactionRow[]): AccountingTransactionRow[] {
  return rows.map(transactionForBrowser);
}

export async function getTransactionById(id: number): Promise<AccountingTransactionRow | null> {
  const res = await query<AccountingTransactionRow>(`${TRANSACTION_SELECT} WHERE t.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Manual entries only (income, or an expense within/over the approval
// threshold) — auto-posted rows (PO-received, payroll, recurring expenses)
// go through their own dedicated insert below and always post 'approved'
// immediately, since they're already the result of an approved action
// elsewhere (a received PO, a run payroll, a scheduled recurring expense).
export async function createTransaction(input: {
  date: string;
  description: string;
  amount: number;
  currency: string;
  type: TransactionType;
  category: string;
  createdBy: number;
  createdByUsername: string;
  actorRole: UserRole;
  financialAccountId?: number | null;
  attachmentUrl?: string | null;
  taxable?: boolean;
  vatRate?: number | null;
  // v4 per-record narrowing — optional; defaults to untagged
  // (Department-wide visible), same as every existing row.
  projectId?: number | null;
  teamId?: number | null;
  // Org-hierarchy dashboard redesign — explicit department, used only when
  // projectId/teamId don't already determine it (see resolveDepartmentId).
  departmentId?: number | null;
  // 0.5.45: the ledger account it posts to (an income account for income,
  // an expense account for an expense; the route checks which).
  glAccountId?: number | null;
}): Promise<AccountingTransactionRow> {
  if (await isDateInClosedPeriod(input.date)) throw new Error("PERIOD_CLOSED");

  const taxable = input.taxable ?? false;
  const vatRate = taxable ? input.vatRate ?? null : null;
  const vatAmount = taxable && vatRate !== null ? vatAmountFor(input.amount, vatRate, input.currency) : null;
  // 0.5.58 (the user: "use total paid"): the approval threshold is checked
  // against what the bank pays, amount + VAT, not the price before VAT.
  const totalPaid = input.amount + (vatAmount ?? 0);
  // 0.5.88 (F6): the approval steps it needs (lib/approvals.ts); none, and
  // it's approved now.
  const steps = await approvalStepsFor(input.type, totalPaid, input.currency, input.date, { id: input.createdBy, role: input.actorRole });
  const status: TransactionStatus = steps.length > 0 ? "pending" : "approved";
  const departmentId = await resolveDepartmentId(input);

  const res = await withTransaction(async (client) => {
    const inserted = await client.query<{ id: number }>(
    `INSERT INTO accounting_transactions
       (date, description, amount, currency, type, category, created_by, status,
        financial_account_id, attachment_url, taxable, vat_rate, vat_amount, project_id, team_id, department_id,
        gl_account_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
    [
      input.date,
      input.description,
      input.amount,
      input.currency,
      input.type,
      input.category,
      input.createdBy,
      status,
      input.financialAccountId ?? null,
      input.attachmentUrl ?? null,
      taxable,
      vatRate,
      vatAmount,
      input.projectId ?? null,
      input.teamId ?? null,
      departmentId,
      input.glAccountId ?? null,
    ]
  );
    await insertSteps(client, "expense", inserted.rows[0].id, steps);
    return inserted;
  });
  // Approved straight away → posted to the journal now (lib/gl/postings.ts);
  // a pending one posts when it's approved.
  await postGlChanges([{ type: "transaction", id: res.rows[0].id }], {
    id: input.createdBy,
    username: input.createdByUsername,
  });
  const created = await getTransactionById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created transaction");
  await insertAuditLog({
    entityType: "accounting_transaction",
    entityId: created.id,
    field: "created",
    oldValue: null,
    newValue: `type=${created.type}; amount=${created.amount}; category=${created.category}; status=${created.status}`,
    actorId: input.createdBy,
    actorUsername: input.createdByUsername,
  });
  return created;
}

// Income never needs approval; a Super Admin's own expense entry is already
// backed by the authority that would otherwise have to approve it, so it
// posts immediately too. A currency with no configured exchange rate can't
// be checked against the threshold, so it falls back to requiring approval
// — same no-silent-default precedent as the currency-blending layer.
// Resolves the rate for this entry's own `date` (usually today, but a
// backdated entry uses that month's own historical rate) rather than
// whatever the rate happens to be right now.
//
// 0.5.88 (F6 phase b; the user, 2026-12-06): instead of "over 200 → the
// Super Admin", the steps from the approval rules in Settings: the
// creator's manager above one threshold, the CEO or the Super Admin above a
// higher one (lib/approvalsDisplay.ts plannedSteps).
export async function approvalStepsFor(
  type: TransactionType,
  amount: number,
  currency: string,
  date: string,
  creator: { id: number; role: UserRole }
): Promise<PlannedStep[]> {
  if (type === "income" || creator.role === "super_admin") return [];
  const baseCurrency = await getBaseCurrency();
  const snapshot = await getExchangeRateSnapshot();
  const converted = convertToBaseForDate(amount, currency, date, baseCurrency, snapshot);
  // 0.5.89 (A2): a staff expense claim (below Admin level) also waits for
  // the accountant's check.
  return planSteps("expense", { id: creator.id, isSuperAdmin: false, verify: creator.role === "user" }, converted);
}

// Super-Admin-only — approve or reject a pending expense. A rejected
// transaction stays in the system (for audit) but, like a pending one,
// never counts toward the ledger's totals — only 'approved' rows do.
//
// Decides a *pending* expense only — the UPDATE itself checks, so two
// decisions at the same moment can't both land (before, the second
// silently replaced the first, e.g. approved → rejected, with an audit row
// and a "decided" email for each). null: no longer pending, or gone — the
// route tells which. The audit diff is always pending → new status, since
// that's the only row the UPDATE can match.
//
// Approving is also refused while the expense's date is in a closed period
// (0.4.54, the user's call: approving would change that closed month's
// totals; rejecting doesn't, so it stays allowed — and a rejected one can
// then be moved to the open period, resubmitRejectedTransaction() below).
// Checked inside the UPDATE, so a period closed a moment earlier still
// counts; the route reports it as its own 409.
export async function decideTransaction(
  id: number,
  input: { status: "approved" | "rejected"; decidedBy: number; decidedByUsername: string }
): Promise<AccountingTransactionRow | null> {
  const res = await query(
    `UPDATE accounting_transactions t SET status = $1, decided_by = $2, decided_at = now()
     WHERE t.id = $3 AND t.status = 'pending'
       AND ($1::text <> 'approved' OR NOT ${inClosedPeriodSql("t")})`,
    [input.status, input.decidedBy, id]
  );
  if (res.rowCount === 0) return null;
  // 0.5.88: decided directly (the Super Admin, or the last approval step):
  // anything still waiting is cancelled.
  await cancelWaitingSteps("expense", id, `Decided directly by ${input.decidedByUsername}`);
  // 0.5.90 (A2): a staff member's vendor bill follows its ledger row; once
  // approved, the bill posts (lib/gl/postingRules.ts vendorInvoiceEntries).
  const bills = await query<{ id: number }>(
    `UPDATE vendor_invoices SET status = $1 WHERE transaction_id = $2 AND status = 'pending' RETURNING id`,
    [input.status, id]
  );
  // Approved → posted to the journal; rejected → nothing to post.
  await postGlChanges(
    [{ type: "transaction", id }, ...bills.rows.map((b) => ({ type: "vendor_invoice" as const, id: b.id }))],
    { id: input.decidedBy, username: input.decidedByUsername }
  );
  await logFieldDiffs(
    "accounting_transaction",
    id,
    { status: "pending" },
    { status: input.status },
    ["status"],
    input.decidedBy,
    input.decidedByUsername
  );
  return getTransactionById(id);
}

export type ResubmitResult =
  | { ok: true; transaction: AccountingTransactionRow }
  | { ok: false; reason: "NOT_FOUND" | "NOT_REJECTED" | "NOT_IN_CLOSED_PERIOD" | "TODAY_CLOSED" };

// 0.4.54, the user's call: a *rejected* expense dated in a closed period
// can "jump into the currently opened one" — its date moves to today
// (Muscat) and it goes back to pending for a fresh decision. Only rejected
// ones (they never counted toward the closed month's totals, so moving one
// out changes nothing already reported) and only while their date is
// still closed (an open-period rejection has nothing to escape). Row-locked
// in one transaction, so two clicks can't both move it.
export async function resubmitRejectedTransaction(
  id: number,
  actor: { id: number; username: string }
): Promise<ResubmitResult> {
  const today = toMuscatDateInput(new Date());
  type Moved = { ok: true; oldDate: string } | Extract<ResubmitResult, { ok: false }>;
  const outcome = await withTransaction(async (client): Promise<Moved> => {
    const cur = await client.query<{ date: string; status: TransactionStatus; in_closed_period: boolean }>(
      `SELECT t.date, t.status, ${inClosedPeriodSql("t")} AS in_closed_period
       FROM accounting_transactions t WHERE t.id = $1 FOR UPDATE`,
      [id]
    );
    const row = cur.rows[0];
    if (!row) return { ok: false, reason: "NOT_FOUND" };
    if (row.status !== "rejected") return { ok: false, reason: "NOT_REJECTED" };
    if (!row.in_closed_period) return { ok: false, reason: "NOT_IN_CLOSED_PERIOD" };
    const todayClosed = await client.query(
      `SELECT 1 FROM closed_periods WHERE reopened_at IS NULL AND period_start <= $1 AND period_end >= $1 LIMIT 1`,
      [today]
    );
    if (todayClosed.rows.length > 0) return { ok: false, reason: "TODAY_CLOSED" };
    await client.query(
      `UPDATE accounting_transactions SET date = $1, status = 'pending', decided_by = NULL, decided_at = NULL WHERE id = $2`,
      [today, id]
    );
    return { ok: true, oldDate: row.date };
  });
  if (!outcome.ok) return outcome;
  await postGlChanges([{ type: "transaction", id }], actor);
  await logFieldDiffs(
    "accounting_transaction",
    id,
    { date: outcome.oldDate, status: "rejected" },
    { date: today, status: "pending" },
    ["date", "status"],
    actor.id,
    actor.username
  );
  const transaction = await getTransactionById(id);
  if (!transaction) return { ok: false, reason: "NOT_FOUND" };
  return { ok: true, transaction };
}

// Blocks deleting a transaction dated inside a still-closed period — same
// lock createTransaction() enforces on the way in.
export async function deleteTransaction(id: number, actor: { id: number; username: string }): Promise<void> {
  const existing = await getTransactionById(id);
  if (existing && (await isDateInClosedPeriod(existing.date))) throw new Error("PERIOD_CLOSED");
  await withTransaction(async (client) => {
    await client.query(`DELETE FROM accounting_transactions WHERE id = $1`, [id]);
    // 0.5.88: its approval steps go with it.
    await client.query(`DELETE FROM approval_steps WHERE document_type = 'expense' AND document_id = $1`, [id]);
    // 0.5.69: a payment's invoice is no longer paid in full.
    if (existing?.customer_invoice_id) {
      await client.query(`UPDATE issued_invoices SET status = 'sent', updated_at = now() WHERE id = $1 AND status = 'paid'`, [
        existing.customer_invoice_id,
      ]);
    }
  });
  // Its journal entry, if it had one, is reversed (lib/gl/postings.ts).
  await postGlChanges(
    [
      { type: "transaction", id },
      ...(existing?.customer_invoice_id ? [{ type: "invoice" as const, id: existing.customer_invoice_id }] : []),
    ],
    actor
  );
  if (existing?.attachment_url) {
    await deleteStoredFile(existing.attachment_url);
  }
  if (existing) {
    await insertAuditLog({
      entityType: "accounting_transaction",
      entityId: id,
      field: "deleted",
      oldValue: `date=${existing.date}; description=${existing.description}; amount=${existing.amount}; currency=${existing.currency}; type=${existing.type}; category=${existing.category}; status=${existing.status}`,
      newValue: null,
      actorId: actor.id,
      actorUsername: actor.username,
    });
  }
}

export type PayrollRunRow = {
  id: number;
  run_month: string; // "YYYY-MM-DD", first of month
  run_by: number | null;
  run_by_username: string | null;
  created_at: Date;
};

const PAYROLL_RUN_SELECT = `
  SELECT r.id, r.run_month, r.run_by, u.username AS run_by_username, r.created_at
  FROM payroll_runs r
  LEFT JOIN users u ON u.id = r.run_by
`;

export async function listPayrollRuns(): Promise<PayrollRunRow[]> {
  const res = await query<PayrollRunRow>(`${PAYROLL_RUN_SELECT} ORDER BY r.run_month DESC`);
  return res.rows;
}

// Paginated sibling — used only by the Payroll tab's UI table (via its API
// route). runPayroll()'s post-insert `.find(r => r.id === runId)` lookup
// below needs the complete unpaginated list, so it keeps calling
// listPayrollRuns() above.
export async function listPayrollRunsPage(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<PayrollRunRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = PAYROLL_RUN_SELECT.replace(
    "FROM payroll_runs r",
    ", COUNT(*) OVER() AS total_count FROM payroll_runs r"
  );
  const res = await query<PayrollRunRow & { total_count: string }>(
    `${selectWithCount} ORDER BY r.run_month DESC LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export type RunPayrollResult =
  | {
      ok: true;
      run: PayrollRunRow;
      transactionsCreated: number;
      // For the payroll-run email (org structure Phase 6) — computed here
      // rather than re-derived by the route, since this function already has
      // `payable` in hand. totalsByCurrency: salaries can be set in more than
      // one currency, so a run may post several totals, not one.
      totalsByCurrency: Record<string, number>;
      paidUserIds: number[];
    }
  | { ok: false; error: string };

// One expense transaction per employee with a salary set. `runMonth` is a
// "YYYY-MM-01" date string; the UNIQUE constraint on payroll_runs.run_month
// is what actually stops a month being run twice (surfaced here as a 409).
//
// All or nothing (0.4.57, v5 "Half-done and double-run writes" item 1): the
// run row and every salary posting commit together. Before, each was its
// own pooled call, so a failure partway (a dropped connection, a timeout)
// left the run row — and the UNIQUE then refused every retry, "already been
// run" — with only some salaries in the ledger and no in-app repair. Two
// runs for one month at the same moment: the second's INSERT waits on the
// first's uncommitted UNIQUE entry, then gets 23505 → the same answer. The
// salaries go in as one multi-row INSERT (one round trip, not one each).
//
// Also refused for a month inside a closed period (0.4.57): the salaries
// post as approved expenses dated `runMonth`, which would change that
// closed month's totals — the rule createTransaction() already enforces.
// 0.5.65: `financialAccountId` is the bank or cash account the salaries are
// paid from. It holds one currency, so only the salaries in it are paid from
// it; the rest stay in Bank — main. null = all in Bank — main, as before.
export async function runPayroll(
  runMonth: string,
  actor: { id: number; username: string },
  financialAccountId: number | null = null
): Promise<RunPayrollResult> {
  if (await isDateInClosedPeriod(runMonth)) {
    return { ok: false, error: "That month is inside a closed accounting period — reopen it before running payroll" };
  }

  const employees = await listEmployeesWithDetails();
  const payable = employees.filter((e) => e.salary !== null);
  const bankCurrency = financialAccountId === null ? null : await bankAccountCurrency(financialAccountId);

  let runId: number;
  let salaryIds: number[] = [];
  try {
    runId = await withTransaction(async (client) => {
      const res = await client.query<{ id: number }>(
        `INSERT INTO payroll_runs (run_month, run_by) VALUES ($1, $2) RETURNING id`,
        [runMonth, actor.id]
      );
      const id = res.rows[0].id;
      if (payable.length > 0) {
        const salaries = await client.query<{ id: number }>(
          `INSERT INTO accounting_transactions (date, description, amount, currency, type, category, payroll_run_id, created_by, financial_account_id)
           SELECT $1::date, s.description, s.amount, s.currency, 'expense', 'Payroll', $2::int, $3::int,
                  CASE WHEN upper(s.currency) = upper($7::text) THEN $8::int END
           FROM unnest($4::text[], $5::numeric[], $6::text[]) AS s(description, amount, currency)
           RETURNING id`,
          [
            runMonth,
            id,
            actor.id,
            payable.map((e) => `Salary — ${e.username}`),
            payable.map((e) => e.salary),
            payable.map((e) => e.salary_currency),
            bankCurrency,
            bankCurrency === null ? null : financialAccountId,
          ]
        );
        salaryIds = salaries.rows.map((r) => r.id);
      }
      return id;
    });
  } catch (err: any) {
    if (err?.code === "23505" && (!err.table || err.table === "payroll_runs")) {
      return { ok: false, error: "Payroll has already been run for this month" };
    }
    throw err;
  }

  // Each salary posts to Salaries and wages (lib/gl/postingRules.ts).
  await postGlChanges(
    salaryIds.map((id) => ({ type: "transaction", id })),
    actor
  );

  const totalsByCurrency: Record<string, number> = {};
  for (const e of payable) {
    totalsByCurrency[e.salary_currency] = (totalsByCurrency[e.salary_currency] ?? 0) + Number(e.salary);
  }

  // Logged once for the run itself, not once per auto-posted salary
  // transaction — those already show up individually in the Ledger with
  // payroll_run_id set, so per-transaction audit rows would be pure noise.
  await insertAuditLog({
    entityType: "payroll_run",
    entityId: runId,
    field: "created",
    oldValue: null,
    newValue: `run_month=${runMonth}; employees_paid=${payable.length}`,
    actorId: actor.id,
    actorUsername: actor.username,
  });

  const run = (await listPayrollRuns()).find((r) => r.id === runId)!;
  return {
    ok: true,
    run,
    transactionsCreated: payable.length,
    totalsByCurrency,
    paidUserIds: payable.map((e) => e.user_id),
  };
}
