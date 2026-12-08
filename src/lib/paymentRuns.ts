import { query, runInTransaction } from "@/lib/db";
import { isDateInClosedPeriod } from "@/lib/periodClosing";
import { createPayment } from "@/lib/vendorPayments";
import { createPayout } from "@/lib/investors";
import { approverIdentity } from "@/lib/approvals";
import { moduleLevel } from "@/lib/orgModules";
import type { UserRole } from "@/lib/users";
import { billAvailableTh, itemAmountError, type PaymentRunItemKind, type PaymentRunStatus } from "@/lib/paymentRunsDisplay";

// Payment runs (0.5.91, A3 phase d). The accountant (Approve on Accounting,
// Admin-level included) prepares a run; the CEO or the Super Admin releases
// it, which records the payments and posts them. Refusals are
// PaymentRunErrors (the route turns them into 400 / 403 / 404 / 409).

export class PaymentRunError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400
  ) {
    super(message);
  }
}

export type PaymentRunRow = {
  id: number;
  status: PaymentRunStatus;
  financial_account_id: number | null;
  financial_account_name: string | null;
  currency: string;
  pay_date: string;
  note: string;
  return_comment: string;
  created_by: number | null;
  created_by_username: string;
  created_at: Date;
  submitted_at: Date | null;
  released_by_username: string | null;
  released_at: Date | null;
  items: number;
  total: string;
};

export type PaymentRunItemRow = {
  id: number;
  kind: PaymentRunItemKind;
  vendor_invoice_id: number | null;
  investment_id: number | null;
  amount: string;
  label: string;
  vendor_payment_id: number | null;
  payout_id: number | null;
};

const RUN_SELECT = `
  SELECT r.id, r.status, r.financial_account_id, fa.name AS financial_account_name, r.currency, r.pay_date::text,
         r.note, r.return_comment, r.created_by, r.created_by_username, r.created_at, r.submitted_at,
         r.released_by_username, r.released_at,
         (SELECT COUNT(*) FROM payment_run_items i WHERE i.run_id = r.id)::int AS items,
         COALESCE((SELECT SUM(i.amount) FROM payment_run_items i WHERE i.run_id = r.id), 0)::text AS total
  FROM payment_runs r LEFT JOIN financial_accounts fa ON fa.id = r.financial_account_id`;

// What a bill item reads as: "Vendor (PO #12): invoice 77".
const ITEM_SELECT = `
  SELECT i.id, i.kind, i.vendor_invoice_id, i.investment_id, i.amount::text, i.vendor_payment_id, i.payout_id,
         CASE WHEN i.kind = 'vendor_bill'
              THEN po.vendor_name || ' (PO #' || po.id || ')' || CASE WHEN vi.invoice_number <> '' THEN ': invoice ' || vi.invoice_number ELSE '' END
              ELSE inv.name || ' (investment #' || inm.id || ')' END AS label
  FROM payment_run_items i
  LEFT JOIN vendor_invoices vi ON vi.id = i.vendor_invoice_id
  LEFT JOIN purchase_orders po ON po.id = vi.purchase_order_id
  LEFT JOIN investments inm ON inm.id = i.investment_id
  LEFT JOIN investors inv ON inv.id = inm.investor_id`;

type Session = { uid: number; role: UserRole; username: string };

// Who may prepare (the accountant) and who may release (the CEO or the
// Super Admin).
export async function paymentRunRoles(session: Session): Promise<{ canPrepare: boolean; canRelease: boolean }> {
  const [level, who] = await Promise.all([moduleLevel(session, "accounting"), approverIdentity(session)]);
  return { canPrepare: level === "approve", canRelease: who.isSuperAdmin || who.isCeo };
}

export async function listPaymentRuns(): Promise<PaymentRunRow[]> {
  return (await query<PaymentRunRow>(`${RUN_SELECT} ORDER BY r.id DESC LIMIT 100`)).rows;
}

export async function getPaymentRun(id: number): Promise<{ run: PaymentRunRow; items: PaymentRunItemRow[] } | null> {
  const run = (await query<PaymentRunRow>(`${RUN_SELECT} WHERE r.id = $1`, [id])).rows[0];
  if (!run) return null;
  const items = (await query<PaymentRunItemRow>(`${ITEM_SELECT} WHERE i.run_id = $1 ORDER BY i.id`, [id])).rows;
  return { run, items };
}

// Approved bills in `currency` with something left to put in a run (owed,
// less other open runs' items), and investments in `currency`, for the
// "add" pickers.
export async function paymentRunCandidates(runId: number): Promise<{
  bills: { id: number; label: string; owed: number; available: number }[];
  investments: { id: number; label: string }[];
}> {
  const run = (await query<{ currency: string }>(`SELECT currency FROM payment_runs WHERE id = $1`, [runId])).rows[0];
  if (!run) return { bills: [], investments: [] };
  const bills = await query<{ id: number; label: string; owed: string; reserved: string }>(
    `SELECT vi.id,
            po.vendor_name || ' (PO #' || po.id || ')' || CASE WHEN vi.invoice_number <> '' THEN ': invoice ' || vi.invoice_number ELSE '' END AS label,
            (vi.amount + vi.vat_amount - COALESCE((SELECT SUM(vp.amount) FROM vendor_payments vp WHERE vp.vendor_invoice_id = vi.id), 0))::text AS owed,
            COALESCE((SELECT SUM(i.amount) FROM payment_run_items i JOIN payment_runs r ON r.id = i.run_id
                      WHERE i.vendor_invoice_id = vi.id AND r.status IN ('draft', 'submitted') AND r.id <> $2), 0)::text AS reserved
     FROM vendor_invoices vi JOIN purchase_orders po ON po.id = vi.purchase_order_id
     WHERE vi.status = 'approved' AND upper(vi.currency) = upper($1)
     ORDER BY vi.invoice_date, vi.id`,
    [run.currency, runId]
  );
  const th = (v: string) => Math.round(parseFloat(v) * 1000);
  const investments = await query<{ id: number; label: string }>(
    `SELECT inm.id, inv.name || ' (investment #' || inm.id || ', ' || inm.investment_type || ')' AS label
     FROM investments inm JOIN investors inv ON inv.id = inm.investor_id
     WHERE upper(inm.currency) = upper($1) ORDER BY inv.name, inm.id`,
    [run.currency]
  );
  return {
    bills: bills.rows
      .map((b) => ({ id: b.id, label: b.label, owed: th(b.owed) / 1000, available: billAvailableTh(th(b.owed), th(b.reserved)) / 1000 }))
      .filter((b) => b.available > 0),
    investments: investments.rows,
  };
}

export async function createPaymentRun(input: { financialAccountId: number; payDate: string; note: string }, actor: Session): Promise<number> {
  const acc = (await query<{ currency: string }>(`SELECT currency FROM financial_accounts WHERE id = $1`, [input.financialAccountId])).rows[0];
  if (!acc) throw new PaymentRunError("Choose the bank or cash account it's paid from.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.payDate)) throw new PaymentRunError("Choose the pay date.");
  const res = await query<{ id: number }>(
    `INSERT INTO payment_runs (financial_account_id, currency, pay_date, note, created_by, created_by_username)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [input.financialAccountId, acc.currency, input.payDate, input.note.slice(0, 500), actor.uid, actor.username]
  );
  return res.rows[0].id;
}

async function lockRun(id: number): Promise<{ status: PaymentRunStatus; currency: string; pay_date: string; financial_account_id: number | null; created_by: number | null }> {
  const r = (
    await query<{ status: PaymentRunStatus; currency: string; pay_date: string; financial_account_id: number | null; created_by: number | null }>(
      `SELECT status, currency, pay_date::text, financial_account_id, created_by FROM payment_runs WHERE id = $1 FOR UPDATE`,
      [id]
    )
  ).rows[0];
  if (!r) throw new PaymentRunError("That payment run no longer exists.", 404);
  return r;
}

// Adds an item to a draft run: a bill (no more than is left to pay on it)
// or an investor payout.
export async function addPaymentRunItem(
  runId: number,
  item: { kind: PaymentRunItemKind; vendorInvoiceId?: number; investmentId?: number; amount: number }
): Promise<void> {
  await runInTransaction(async () => {
    const run = await lockRun(runId);
    if (run.status !== "draft") throw new PaymentRunError("Only a draft run can change.", 409);
    const amountTh = Math.round(item.amount * 1000);
    if (item.kind === "vendor_bill") {
      const cands = (await paymentRunCandidates(runId)).bills;
      const bill = cands.find((b) => b.id === item.vendorInvoiceId);
      const already = (await query(`SELECT 1 FROM payment_run_items WHERE run_id = $1 AND vendor_invoice_id = $2`, [runId, item.vendorInvoiceId])).rows.length;
      if (already) throw new PaymentRunError("That bill is already in this run.", 409);
      if (!bill) throw new PaymentRunError("That bill isn't approved, isn't in this run's currency, or has nothing left to pay.", 409);
      const err = itemAmountError(amountTh, Math.round(bill.available * 1000));
      if (err) throw new PaymentRunError(err);
      await query(`INSERT INTO payment_run_items (run_id, kind, vendor_invoice_id, amount) VALUES ($1, 'vendor_bill', $2, $3)`, [runId, item.vendorInvoiceId, amountTh / 1000]);
    } else {
      const inv = (await query<{ currency: string }>(`SELECT currency FROM investments WHERE id = $1`, [item.investmentId])).rows[0];
      if (!inv) throw new PaymentRunError("That investment no longer exists.", 404);
      if (inv.currency.toUpperCase() !== run.currency.toUpperCase()) throw new PaymentRunError(`That investment is in ${inv.currency}; this run pays in ${run.currency}.`);
      const err = itemAmountError(amountTh, null);
      if (err) throw new PaymentRunError(err);
      await query(`INSERT INTO payment_run_items (run_id, kind, investment_id, amount) VALUES ($1, 'investor_payout', $2, $3)`, [runId, item.investmentId, amountTh / 1000]);
    }
    return { result: undefined, commit: true };
  });
}

export async function removePaymentRunItem(runId: number, itemId: number): Promise<void> {
  await runInTransaction(async () => {
    const run = await lockRun(runId);
    if (run.status !== "draft") throw new PaymentRunError("Only a draft run can change.", 409);
    await query(`DELETE FROM payment_run_items WHERE id = $1 AND run_id = $2`, [itemId, runId]);
    return { result: undefined, commit: true };
  });
}

type ChangeResult = { released: { vendorPayments: number[]; payouts: number[] } | null; createdBy: number | null };

// draft → submitted (the accountant); submitted → draft with a reason, or
// → released (the CEO or the Super Admin); draft / submitted → cancelled.
export async function changePaymentRun(
  runId: number,
  action: "submit" | "return" | "cancel" | "release",
  actor: Session,
  comment = ""
): Promise<ChangeResult> {
  return runInTransaction<ChangeResult>(async () => {
    const run = await lockRun(runId);
    const roles = await paymentRunRoles(actor);
    if (action === "submit") {
      if (!roles.canPrepare) throw new PaymentRunError("Only the accountant prepares payment runs.", 403);
      if (run.status !== "draft") throw new PaymentRunError("Only a draft run can be submitted.", 409);
      const n = (await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM payment_run_items WHERE run_id = $1`, [runId])).rows[0].n;
      if (n === 0) throw new PaymentRunError("Add at least one payment first.");
      await query(`UPDATE payment_runs SET status = 'submitted', submitted_at = now(), return_comment = '' WHERE id = $1`, [runId]);
      return { result: { released: null, createdBy: run.created_by }, commit: true };
    }
    if (action === "cancel") {
      if (!roles.canPrepare && !roles.canRelease) throw new PaymentRunError("Only the accountant, the CEO or the Super Admin can cancel it.", 403);
      if (run.status !== "draft" && run.status !== "submitted") throw new PaymentRunError("Only a draft or waiting run can be cancelled.", 409);
      await query(`UPDATE payment_runs SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [runId]);
      return { result: { released: null, createdBy: run.created_by }, commit: true };
    }
    if (!roles.canRelease) throw new PaymentRunError("Only the CEO or the Super Admin releases a payment run.", 403);
    if (run.status !== "submitted") throw new PaymentRunError("Only a run waiting for release can be released or returned.", 409);
    if (action === "return") {
      if (!comment.trim()) throw new PaymentRunError("Say why it's going back.");
      await query(`UPDATE payment_runs SET status = 'draft', return_comment = $2 WHERE id = $1`, [runId, comment.trim().slice(0, 500)]);
      return { result: { released: null, createdBy: run.created_by }, commit: true };
    }
    // Release: the creator can't release their own run unless they're the
    // Super Admin.
    if (run.created_by === actor.uid && actor.role !== "super_admin") throw new PaymentRunError("You prepared this run; someone else releases it.", 403);
    if (await isDateInClosedPeriod(run.pay_date)) throw new PaymentRunError("Its pay date is inside a closed period. Return it to change the date.", 409);
    const items = (await query<PaymentRunItemRow>(`${ITEM_SELECT} WHERE i.run_id = $1 ORDER BY i.id`, [runId])).rows;
    const vendorPayments: number[] = [];
    const payouts: number[] = [];
    for (const it of items) {
      if (it.kind === "vendor_bill") {
        const owed = (
          await query<{ owed: string; status: string }>(
            `SELECT (vi.amount + vi.vat_amount - COALESCE((SELECT SUM(vp.amount) FROM vendor_payments vp WHERE vp.vendor_invoice_id = vi.id), 0))::text AS owed, vi.status
             FROM vendor_invoices vi WHERE vi.id = $1 FOR UPDATE`,
            [it.vendor_invoice_id]
          )
        ).rows[0];
        if (!owed || owed.status !== "approved") throw new PaymentRunError(`${it.label} is no longer an approved bill. Return the run and remove it.`, 409);
        if (Math.round(parseFloat(it.amount) * 1000) > Math.round(parseFloat(owed.owed) * 1000)) {
          throw new PaymentRunError(`${it.label} now has only ${owed.owed} left to pay. Return the run and change it.`, 409);
        }
        const p = await createPayment({
          vendorInvoiceId: it.vendor_invoice_id!,
          amount: parseFloat(it.amount),
          date: run.pay_date,
          method: "Payment run",
          reference: `Payment run #${runId}`,
          financialAccountId: run.financial_account_id,
          createdBy: actor.uid,
        });
        await query(`UPDATE payment_run_items SET vendor_payment_id = $1 WHERE id = $2`, [p.id, it.id]);
        vendorPayments.push(p.id);
      } else {
        const p = await createPayout({
          investmentId: it.investment_id!,
          amount: parseFloat(it.amount),
          currency: run.currency,
          date: run.pay_date,
          createdBy: actor.uid,
          financialAccountId: run.financial_account_id,
        });
        await query(`UPDATE payment_run_items SET payout_id = $1 WHERE id = $2`, [p.id, it.id]);
        payouts.push(p.id);
      }
    }
    await query(`UPDATE payment_runs SET status = 'released', released_by = $2, released_by_username = $3, released_at = now() WHERE id = $1`, [
      runId,
      actor.uid,
      actor.username,
    ]);
    return { result: { released: { vendorPayments, payouts }, createdBy: run.created_by }, commit: true };
  });
}

// Runs waiting for release, for the Approvals page and banner (the CEO and
// the Super Admin only).
export async function runsWaitingForRelease(session: Session): Promise<PaymentRunRow[]> {
  const roles = await paymentRunRoles(session);
  if (!roles.canRelease) return [];
  return (await query<PaymentRunRow>(`${RUN_SELECT} WHERE r.status = 'submitted' ORDER BY r.submitted_at`)).rows.filter(
    (r) => r.created_by !== session.uid || session.role === "super_admin"
  );
}
