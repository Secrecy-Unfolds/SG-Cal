import { query, runInTransaction } from "@/lib/db";
import { getBaseCurrency } from "@/lib/settings";
import { isExpatCountry } from "@/lib/hrDisplay";
import { postJournalEntry } from "@/lib/gl/journal";
import { systemAccounts } from "@/lib/gl/postings";
import { getPayRates, payrollRoles } from "@/lib/payroll";
import type { UserRole } from "@/lib/users";
import {
  ONE_OFF_KINDS,
  computePay,
  payrollPostingLines,
  unpaidDaysInMonth,
  type OneOffKind,
  type PayRates,
  type PayResult,
} from "@/lib/payrollDisplay";

// The monthly payroll batch (0.5.93, phase e part 2; the user's flow: HR
// prepares, the accountant verifies, the CEO or the Super Admin releases).
// A payroll_runs row with a status. Refusals are PayrollError.

export class PayrollError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400
  ) {
    super(message);
  }
}

export type BatchStatus = "draft" | "submitted" | "verified" | "released" | "cancelled";
export const BATCH_STATUS_LABELS: Record<BatchStatus, string> = {
  draft: "Being prepared",
  submitted: "Waiting for the accountant",
  verified: "Waiting for release",
  released: "Released",
  cancelled: "Cancelled",
};

export type BatchRow = {
  id: number;
  run_month: string;
  status: BatchStatus;
  currency: string;
  pay_date: string | null;
  financial_account_id: number | null;
  financial_account_name: string | null;
  run_by: number | null;
  prepared_by_username: string | null;
  verified_by_username: string | null;
  released_by_username: string | null;
  released_at: Date | null;
  return_comment: string;
  people: number;
};

export type LineRow = {
  id: number;
  user_id: number | null;
  username: string;
  department_id: number | null;
  basic: string;
  allowances: string;
  unpaid_days: string;
  omani: boolean;
  gross: string | null;
  net: string | null;
  items: { id: number; kind: OneOffKind; label: string; amount: string }[];
};

type Session = { uid: number; role: UserRole; username: string };

const BATCH_SELECT = `
  SELECT r.id, r.run_month::text, r.status, r.currency, r.pay_date::text, r.financial_account_id, fa.name AS financial_account_name,
         r.run_by, r.prepared_by_username, r.verified_by_username, r.released_by_username, r.released_at, r.return_comment,
         (SELECT COUNT(*) FROM payroll_lines l WHERE l.run_id = r.id)::int AS people
  FROM payroll_runs r LEFT JOIN financial_accounts fa ON fa.id = r.financial_account_id`;

export async function listBatches(): Promise<BatchRow[]> {
  return (await query<BatchRow>(`${BATCH_SELECT} WHERE r.status IS NOT NULL ORDER BY r.run_month DESC, r.id DESC LIMIT 36`)).rows;
}

const th = (v: string | number | null) => Math.round(Number(v ?? 0) * 1000);

export function payOfLine(l: LineRow, rates: PayRates): PayResult {
  return computePay(
    {
      basicTh: th(l.basic),
      allowancesTh: th(l.allowances),
      oneOffs: l.items.map((i) => ({ kind: i.kind, amountTh: th(i.amount) })),
      unpaidDays: Number(l.unpaid_days),
      omani: l.omani,
    },
    rates
  );
}

export async function getBatch(id: number): Promise<{ batch: BatchRow; lines: LineRow[] } | null> {
  const batch = (await query<BatchRow>(`${BATCH_SELECT} WHERE r.id = $1 AND r.status IS NOT NULL`, [id])).rows[0];
  if (!batch) return null;
  const lines = (
    await query<Omit<LineRow, "items">>(
      `SELECT id, user_id, username, department_id, basic::text, allowances::text, unpaid_days::text, omani, gross::text, net::text
       FROM payroll_lines WHERE run_id = $1 ORDER BY username`,
      [id]
    )
  ).rows;
  const items = (
    await query<{ id: number; line_id: number; kind: OneOffKind; label: string; amount: string }>(
      `SELECT i.id, i.line_id, i.kind, i.label, i.amount::text FROM payroll_line_items i JOIN payroll_lines l ON l.id = i.line_id WHERE l.run_id = $1 ORDER BY i.id`,
      [id]
    )
  ).rows;
  return { batch, lines: lines.map((l) => ({ ...l, items: items.filter((i) => i.line_id === l.id).map(({ line_id: _l, ...i }) => i) })) };
}

const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

// Each person paid in the batch's currency, from their HR record: the
// basic, the fixed allowances, the month's approved unpaid leave days, and
// whether they're Omani (the HR record's country; empty counts as Oman).
async function linesFromHr(month: string, currency: string) {
  const people = await query<{ user_id: number; username: string; department_id: number | null; salary: string; country: string; allowances: string }>(
    `SELECT ed.user_id, u.username, ed.department_id, ed.salary::text, COALESCE(ed.country, '') AS country,
            COALESCE((SELECT SUM(a.amount) FROM employee_allowances a WHERE a.user_id = ed.user_id), 0)::text AS allowances
     FROM employee_details ed JOIN users u ON u.id = ed.user_id
     WHERE ed.salary IS NOT NULL AND ed.salary > 0 AND upper(ed.salary_currency) = upper($1)
     ORDER BY u.username`,
    [currency]
  );
  const leaves = await query<{ user_id: number; start: string; end: string }>(
    `SELECT user_id, start_date::text AS start, end_date::text AS "end" FROM leave_requests
     WHERE status = 'approved' AND leave_type = 'unpaid' AND start_date <= $2 AND end_date >= $1`,
    [`${month}-01`, monthEnd(month)]
  );
  return people.rows.map((p) => ({
    ...p,
    unpaidDays: unpaidDaysInMonth(leaves.rows.filter((l) => l.user_id === p.user_id), month),
    omani: !isExpatCountry(p.country),
  }));
}

// HR prepares a month ("YYYY-MM"): a draft with a line per person paid in
// the base currency.
export async function prepareBatch(month: string, input: { payDate: string | null; financialAccountId: number | null }, actor: Session): Promise<number> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new PayrollError("Choose the month.");
  const currency = await getBaseCurrency();
  return runInTransaction(async () => {
    const live = await query(`SELECT 1 FROM payroll_runs WHERE run_month = $1 AND (status IS NULL OR status <> 'cancelled')`, [`${month}-01`]);
    if (live.rows.length) throw new PayrollError(`${month} already has a payroll.`, 409);
    const run = await query<{ id: number }>(
      `INSERT INTO payroll_runs (run_month, run_by, status, currency, pay_date, financial_account_id, prepared_by_username)
       VALUES ($1, $2, 'draft', $3, $4, $5, $6) RETURNING id`,
      [`${month}-01`, actor.uid, currency, input.payDate, input.financialAccountId, actor.username]
    );
    const id = run.rows[0].id;
    for (const p of await linesFromHr(month, currency)) {
      await query(
        `INSERT INTO payroll_lines (run_id, user_id, username, department_id, basic, allowances, unpaid_days, omani) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, p.user_id, p.username, p.department_id, p.salary, p.allowances, p.unpaidDays, p.omani]
      );
    }
    return { result: id, commit: true };
  });
}

async function lockBatch(id: number) {
  const b = (
    await query<{ status: BatchStatus; run_month: string; currency: string; pay_date: string | null; financial_account_id: number | null; run_by: number | null }>(
      `SELECT status, run_month::text, currency, pay_date::text, financial_account_id, run_by FROM payroll_runs WHERE id = $1 AND status IS NOT NULL FOR UPDATE`,
      [id]
    )
  ).rows[0];
  if (!b) throw new PayrollError("That payroll no longer exists.", 404);
  return b;
}

// Draft changes, all HR's: the pay date and account, a line's unpaid days
// or Omani flag, one-off lines, leaving someone out, refreshing from HR.
export async function changeDraft(
  id: number,
  change:
    | { kind: "details"; payDate: string | null; financialAccountId: number | null }
    | { kind: "line"; lineId: number; unpaidDays?: number; omani?: boolean }
    | { kind: "addItem"; lineId: number; itemKind: OneOffKind; label: string; amount: number }
    | { kind: "removeItem"; itemId: number }
    | { kind: "removeLine"; lineId: number }
    | { kind: "refresh" }
): Promise<void> {
  await runInTransaction(async () => {
    const b = await lockBatch(id);
    if (b.status !== "draft") throw new PayrollError("Only a payroll being prepared can change.", 409);
    if (change.kind === "details") {
      if (change.payDate && !/^\d{4}-\d{2}-\d{2}$/.test(change.payDate)) throw new PayrollError("Choose the pay date.");
      await query(`UPDATE payroll_runs SET pay_date = $2, financial_account_id = $3 WHERE id = $1`, [id, change.payDate, change.financialAccountId]);
    } else if (change.kind === "line") {
      if (change.unpaidDays !== undefined && !(change.unpaidDays >= 0 && change.unpaidDays <= 31)) throw new PayrollError("Unpaid days: 0 to 31.");
      await query(
        `UPDATE payroll_lines SET unpaid_days = COALESCE($3, unpaid_days), omani = COALESCE($4, omani) WHERE id = $2 AND run_id = $1`,
        [id, change.lineId, change.unpaidDays ?? null, change.omani ?? null]
      );
    } else if (change.kind === "addItem") {
      if (!ONE_OFF_KINDS.includes(change.itemKind)) throw new PayrollError("Choose what it is.");
      if (!(change.amount > 0)) throw new PayrollError("Enter a positive amount.");
      const line = await query(`SELECT 1 FROM payroll_lines WHERE id = $1 AND run_id = $2`, [change.lineId, id]);
      if (!line.rows[0]) throw new PayrollError("That person isn't in this payroll.", 404);
      await query(`INSERT INTO payroll_line_items (line_id, kind, label, amount) VALUES ($1, $2, $3, $4)`, [
        change.lineId,
        change.itemKind,
        change.label.trim().slice(0, 120),
        Math.round(change.amount * 1000) / 1000,
      ]);
    } else if (change.kind === "removeItem") {
      await query(`DELETE FROM payroll_line_items i USING payroll_lines l WHERE i.id = $1 AND l.id = i.line_id AND l.run_id = $2`, [change.itemId, id]);
    } else if (change.kind === "removeLine") {
      await query(`DELETE FROM payroll_lines WHERE id = $1 AND run_id = $2`, [change.lineId, id]);
    } else {
      // Refresh: basics, allowances, unpaid days and Omani from HR again;
      // one-offs kept; new people added.
      const month = b.run_month.slice(0, 7);
      for (const p of await linesFromHr(month, b.currency)) {
        await query(
          `INSERT INTO payroll_lines (run_id, user_id, username, department_id, basic, allowances, unpaid_days, omani)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (run_id, user_id) DO UPDATE SET username = EXCLUDED.username, department_id = EXCLUDED.department_id,
             basic = EXCLUDED.basic, allowances = EXCLUDED.allowances, unpaid_days = EXCLUDED.unpaid_days, omani = EXCLUDED.omani`,
          [id, p.user_id, p.username, p.department_id, p.salary, p.allowances, p.unpaidDays, p.omani]
        );
      }
    }
    return { result: undefined, commit: true };
  });
}

export type BatchAction = "submit" | "verify" | "return" | "release" | "cancel";

// Moves a batch on. Submit (HR): draft → submitted. Verify (the
// accountant): submitted → verified. Return: submitted (the accountant) or
// verified (the releaser) → draft, with a reason. Release (the CEO or the
// Super Admin): verified → released, posting it. Cancel: HR while it's
// being prepared, or the releaser before release. Whoever prepared it
// doesn't verify or release it, unless they're the Super Admin.
export async function actOnBatch(id: number, action: BatchAction, actor: Session, comment = ""): Promise<{ preparedBy: number | null; status: BatchStatus }> {
  const roles = await payrollRoles(actor);
  return runInTransaction(async () => {
    const b = await lockBatch(id);
    const own = b.run_by === actor.uid && actor.role !== "super_admin";
    const set = async (status: BatchStatus, extra = "", params: unknown[] = []) => {
      await query(`UPDATE payroll_runs SET status = $2${extra} WHERE id = $1`, [id, status, ...params]);
      return { result: { preparedBy: b.run_by, status }, commit: true };
    };
    if (action === "submit") {
      if (!roles.isHr) throw new PayrollError("Only HR prepares payroll.", 403);
      if (b.status !== "draft") throw new PayrollError("Only a payroll being prepared can be submitted.", 409);
      if (!b.pay_date || !b.financial_account_id) throw new PayrollError("Choose the pay date and the account it's paid from first.");
      const n = (await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM payroll_lines WHERE run_id = $1`, [id])).rows[0].n;
      if (n === 0) throw new PayrollError("Nobody is in it.");
      return set("submitted", ", submitted_at = now(), return_comment = ''");
    }
    if (action === "verify") {
      if (!roles.isAccountant) throw new PayrollError("Only the accountant verifies payroll.", 403);
      if (own) throw new PayrollError("You prepared it; someone else verifies it.", 403);
      if (b.status !== "submitted") throw new PayrollError("Only a submitted payroll can be verified.", 409);
      return set("verified", ", verified_by = $3, verified_by_username = $4, verified_at = now()", [actor.uid, actor.username]);
    }
    if (action === "return") {
      if (!comment.trim()) throw new PayrollError("Say why it's going back.");
      if (b.status === "submitted" ? !roles.isAccountant : b.status === "verified" ? !roles.isReleaser : true) {
        throw new PayrollError(b.status === "submitted" || b.status === "verified" ? "It isn't yours to return." : "Only a submitted or verified payroll can be returned.", b.status === "submitted" || b.status === "verified" ? 403 : 409);
      }
      return set("draft", ", return_comment = $3, verified_by = NULL, verified_by_username = NULL, verified_at = NULL", [comment.trim().slice(0, 500)]);
    }
    if (action === "cancel") {
      const allowed = (b.status === "draft" && (roles.isHr || roles.isReleaser)) || ((b.status === "submitted" || b.status === "verified") && roles.isReleaser);
      if (!allowed) throw new PayrollError(b.status === "released" || b.status === "cancelled" ? "It can't be cancelled now." : "It isn't yours to cancel.", b.status === "released" || b.status === "cancelled" ? 409 : 403);
      return set("cancelled");
    }
    // Release.
    if (!roles.isReleaser) throw new PayrollError("Only the CEO or the Super Admin releases payroll.", 403);
    if (own) throw new PayrollError("You prepared it; someone else releases it.", 403);
    if (b.status !== "verified") throw new PayrollError("Only a verified payroll can be released.", 409);
    if (!b.pay_date || !b.financial_account_id) throw new PayrollError("It has no pay date or account.", 409);
    const found = await getBatch(id);
    const [rates, sys, bank] = await Promise.all([
      getPayRates(),
      systemAccounts(),
      query<{ gl_account_id: number | null; currency: string }>(`SELECT gl_account_id, currency FROM financial_accounts WHERE id = $1`, [b.financial_account_id]),
    ]);
    const bankRow = bank.rows[0];
    if (!bankRow?.gl_account_id) throw new PayrollError("Its bank account has no ledger account. Open Ledger → Accounts.", 409);
    if (bankRow.currency.toUpperCase() !== b.currency.toUpperCase()) throw new PayrollError(`Its bank account is in ${bankRow.currency}; the payroll is in ${b.currency}.`, 409);
    const need = ["salaries_expense", "social_insurance_expense", "social_insurance_payable", "staff_advances", "salaries_payable"] as const;
    for (const k of need) if (!sys[k]) throw new PayrollError(`The chart has no account for "${k}".`, 409);
    const people = found!.lines.map((l) => ({ line: l, pay: payOfLine(l, rates) }));
    const month = b.run_month.slice(0, 7);
    const { accrual, payment } = payrollPostingLines(
      people.map((p) => ({ username: p.line.username, departmentId: p.line.department_id, pay: p.pay })),
      {
        salaries: sys.salaries_expense!,
        siExpense: sys.social_insurance_expense!,
        siPayable: sys.social_insurance_payable!,
        staffAdvances: sys.staff_advances!,
        salariesPayable: sys.salaries_payable!,
        bank: bankRow.gl_account_id,
      }
    );
    const toLines = (ls: typeof accrual) =>
      ls.map((l) => ({ accountId: l.accountId, description: l.description, debit: l.debitTh / 1000, credit: l.creditTh / 1000, departmentId: l.departmentId }));
    const actorRef = { id: actor.uid, username: actor.username };
    const accrualId = accrual.length
      ? await postJournalEntry({ date: monthEnd(month), description: `Payroll ${month}`, currency: b.currency, lines: toLines(accrual), source: { type: "payroll_run", id, event: "accrued" }, actor: actorRef })
      : null;
    const paymentId = payment.length
      ? await postJournalEntry({ date: b.pay_date, description: `Payroll ${month}: salaries paid`, currency: b.currency, lines: toLines(payment), source: { type: "payroll_run", id, event: "paid" }, actor: actorRef })
      : null;
    for (const p of people) {
      const tx = await query<{ id: number }>(
        `INSERT INTO accounting_transactions (date, description, amount, currency, type, category, status, payroll_run_id, department_id, created_by, financial_account_id)
         VALUES ($1, $2, $3, $4, 'expense', 'Payroll', 'approved', $5, $6, $7, $8) RETURNING id`,
        [monthEnd(month), `Payroll ${month} — ${p.line.username}`, p.pay.employerCostTh / 1000, b.currency, id, p.line.department_id, actor.uid, b.financial_account_id]
      );
      await query(
        `UPDATE payroll_lines SET gross = $2, si_employee = $3, si_employer = $4, net = $5, employer_cost = $6, transaction_id = $7 WHERE id = $1`,
        [p.line.id, p.pay.grossTh / 1000, p.pay.siEmployeeTh / 1000, p.pay.siEmployerTh / 1000, p.pay.netTh / 1000, p.pay.employerCostTh / 1000, tx.rows[0].id]
      );
    }
    await query(
      `UPDATE payroll_runs SET status = 'released', released_by = $2, released_by_username = $3, released_at = now(), accrual_entry_id = $4, payment_entry_id = $5 WHERE id = $1`,
      [id, actor.uid, actor.username, accrualId, paymentId]
    );
    return { result: { preparedBy: b.run_by, status: "released" as BatchStatus }, commit: true };
  });
}

// Batches waiting for this person: submitted ones for the accountant,
// verified ones for the releaser (not their own unless Super Admin).
export async function batchesWaitingFor(session: Session): Promise<BatchRow[]> {
  const roles = await payrollRoles(session);
  const statuses = [...(roles.isAccountant ? ["submitted"] : []), ...(roles.isReleaser ? ["verified"] : [])];
  if (statuses.length === 0) return [];
  const rows = (await query<BatchRow>(`${BATCH_SELECT} WHERE r.status = ANY($1::text[]) ORDER BY r.run_month`, [statuses])).rows;
  return rows.filter((r) => r.run_by !== session.uid || session.role === "super_admin");
}
