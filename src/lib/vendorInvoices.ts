import { query, withTransaction } from "@/lib/db";
import { assertNothingUnder } from "@/lib/inUse";
import { getPurchaseOrderById, type POStatus } from "@/lib/purchaseOrders";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";
import { approvalStepsFor, getTransactionById } from "@/lib/accounting";
import { insertSteps } from "@/lib/approvals";
import type { UserRole } from "@/lib/users";
import type { AccountingTransactionRow } from "@/lib/accounting";
import { roundMoney } from "@/lib/moneyPrecision";
import { vatRateFor, type VatType } from "@/lib/invoicesDisplay";
import { vatAmountFor } from "@/lib/accountingDisplay";

// v2 Procurement workflow Phase 2 — Vendor Invoice. Now the real source of
// the Accounting expense transaction a PO posts, replacing the old direct
// Received-status-triggers-expense link — distinct from (and now standing
// in for) the invoice that transaction used to implicitly represent.

export type VendorInvoiceRow = {
  id: number;
  purchase_order_id: number;
  invoice_number: string;
  invoice_date: string; // "YYYY-MM-DD"
  amount: string; // before VAT; numeric comes back as a string from pg
  // 0.5.74 (A6 part 3): its VAT type, rate and VAT; `total` is what's owed
  // (amount + VAT).
  vat_type: VatType;
  vat_rate: string;
  vat_amount: string;
  total: string;
  currency: string;
  due_date: string | null;
  transaction_id: number | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  // 0.5.90 (A2): a staff member's bill waits (pending) for approval and the
  // accountant's check; only an approved one posts, is owed or can be paid.
  status: "approved" | "pending" | "rejected";
  paid_amount: number; // sum of its vendor_payments, computed live
  outstanding_balance: number; // total - paid_amount, computed live
};

const SELECT = `
  SELECT vi.id, vi.purchase_order_id, vi.invoice_number, vi.invoice_date, vi.amount, vi.currency,
         vi.vat_type, vi.vat_rate, vi.vat_amount, (vi.amount + vi.vat_amount) AS total,
         vi.due_date, vi.transaction_id, vi.created_by, u.username AS created_by_username, vi.created_at, vi.status,
         COALESCE((SELECT SUM(vp.amount) FROM vendor_payments vp WHERE vp.vendor_invoice_id = vi.id), 0) AS paid_amount
  FROM vendor_invoices vi
  LEFT JOIN users u ON u.id = vi.created_by
`;

function withBalance(row: any): VendorInvoiceRow {
  const amount = parseFloat(row.total ?? row.amount);
  const paid = parseFloat(row.paid_amount);
  // 0.5.68: in the invoice currency's decimals (the baisa for the rial).
  return { ...row, paid_amount: paid, outstanding_balance: Math.max(0, roundMoney(amount - paid, row.currency)) };
}

export async function listVendorInvoicesForPO(poId: number): Promise<VendorInvoiceRow[]> {
  const res = await query(`${SELECT} WHERE vi.purchase_order_id = $1 ORDER BY vi.created_at ASC`, [poId]);
  return res.rows.map(withBalance);
}

export type VendorInvoiceReportRow = VendorInvoiceRow & { vendor_name: string; product_name: string };

// The Procurement report (lib/procurementReports.ts, 0.5.29): every vendor
// invoice dated in the period, plus every invoice on the period's POs (for
// each PO's invoiced and outstanding totals), oldest first. Only invoices
// whose PO this person may see (the Purchase orders list's Team/Project
// narrowing) and that passes the report's status and department filters:
// an invoice is never shown for a PO the person can't see.
export async function listVendorInvoicesForReport(
  scope: RecordScope,
  filters: { from: string; to: string; poIds: number[]; status: POStatus | null; departmentId: number | null }
): Promise<VendorInvoiceReportRow[]> {
  const params: unknown[] = [filters.from, filters.to, filters.poIds];
  const where = ["(vi.invoice_date BETWEEN $1::date AND $2::date OR vi.purchase_order_id = ANY($3::int[]))"];
  const scoped = scopeWhereClause(scope, "po", 4);
  if (scoped) {
    where.push(`(${scoped.clause})`);
    params.push(...scoped.params);
  }
  const add = (clause: (n: number) => string, value: unknown) => {
    params.push(value);
    where.push(clause(params.length));
  };
  if (filters.status) add((n) => `po.status = $${n}`, filters.status);
  if (filters.departmentId) add((n) => `po.department_id = $${n}`, filters.departmentId);
  const select = SELECT.replace("vi.created_at,", "vi.created_at, po.vendor_name, po.product_name,");
  const res = await query(
    `${select} JOIN purchase_orders po ON po.id = vi.purchase_order_id
     WHERE ${where.join(" AND ")} ORDER BY vi.invoice_date, vi.id`,
    params
  );
  return res.rows.map(withBalance) as VendorInvoiceReportRow[];
}

export async function getVendorInvoiceById(id: number): Promise<VendorInvoiceRow | null> {
  const res = await query(`${SELECT} WHERE vi.id = $1`, [id]);
  return res.rows[0] ? withBalance(res.rows[0]) : null;
}

// Direct-insert, always 'approved' immediately (accounting_transactions'
// status column defaults to 'approved') — same as every other "already
// the result of an approved action elsewhere" auto-posting in this app
// (a received PO used to post this way, a run payroll still does), not
// routed through createTransaction()'s manual-entry approval-threshold
// gate. Uses the invoice's own entered amount, not a recomputed PO figure.
export async function createVendorInvoice(input: {
  purchaseOrderId: number;
  invoiceNumber: string;
  invoiceDate: string;
  amount: number; // before VAT
  currency: string;
  dueDate: string | null;
  createdBy: number;
  // 0.5.74: the invoice's VAT type; the rate follows (vatRateFor).
  vatType?: VatType;
  // 0.5.90 (A2): who recorded it. Below Admin level, the bill and its
  // ledger row wait for approval (over a threshold) and the accountant's
  // check before it posts; left out, it's approved now (as before).
  recordedBy?: { id: number; role: UserRole };
}): Promise<{ invoice: VendorInvoiceRow; transaction: AccountingTransactionRow }> {
  const po = await getPurchaseOrderById(input.purchaseOrderId);
  if (!po) throw new Error("Purchase order not found");

  const description = `${po.product_name} (PO #${po.id}, ${po.vendor_name})${
    input.invoiceNumber ? ` — Invoice ${input.invoiceNumber}` : ""
  }`;
  // One transaction (0.4.60, v5 "Half-done and double-run writes" item 4):
  // the expense and the invoice it belongs to commit together. Before, the
  // expense was posted first on its own, so a failed invoice insert left an
  // expense in the ledger that no PO screen showed.
  const vatType: VatType = input.vatType ?? "out_of_scope";
  const vatRate = vatRateFor(vatType);
  const vatAmount = vatRate > 0 ? vatAmountFor(input.amount, vatRate, input.currency) : 0;
  const steps =
    input.recordedBy && input.recordedBy.role === "user"
      ? await approvalStepsFor("expense", input.amount + vatAmount, input.currency, input.invoiceDate, input.recordedBy)
      : [];
  const status = steps.length > 0 ? "pending" : "approved";
  const ids = await withTransaction(async (client) => {
    // The ledger row shows the VAT too (it's posted by the invoice, not by
    // itself: lib/gl/postingRules.ts).
    const txRes = await client.query<{ id: number }>(
      `INSERT INTO accounting_transactions (date, description, amount, currency, type, category, purchase_order_id, taxable, vat_rate, vat_amount, status, created_by)
       VALUES ($1, $2, $3, $4, 'expense', 'Procurement', $5, $6, $7, $8, $9, $10) RETURNING id`,
      [input.invoiceDate, description, input.amount, input.currency, po.id, vatAmount > 0, vatAmount > 0 ? vatRate : null, vatAmount > 0 ? vatAmount : null, status, input.createdBy]
    );
    await insertSteps(client, "expense", txRes.rows[0].id, steps);
    const invRes = await client.query<{ id: number }>(
      `INSERT INTO vendor_invoices (purchase_order_id, invoice_number, invoice_date, amount, currency, due_date, transaction_id, created_by, vat_type, vat_rate, vat_amount, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [
        input.purchaseOrderId,
        input.invoiceNumber,
        input.invoiceDate,
        input.amount,
        input.currency,
        input.dueDate,
        txRes.rows[0].id,
        input.createdBy,
        vatType,
        vatRate,
        vatAmount,
        status,
      ]
    );
    return { transactionId: txRes.rows[0].id, invoiceId: invRes.rows[0].id };
  });
  const transaction = await getTransactionById(ids.transactionId);
  if (!transaction) throw new Error("Failed to load created transaction");
  const invoice = await getVendorInvoiceById(ids.invoiceId);
  if (!invoice) throw new Error("Failed to load created invoice");
  return { invoice, transaction };
}

// Doesn't delete the posted transaction — same "don't silently unwind a
// different module's record" caution as goods receipts not deleting their
// linked Inventory item. Delete the transaction from the Ledger directly
// if that's actually intended.
// Refused while the bill has payments or is in an open payment run (0.5.97,
// lib/inUse.ts): it used to delete its payments with it.
export async function deleteVendorInvoice(id: number): Promise<void> {
  const c = (
    await query<{ payments: number; runs: number }>(
      `SELECT (SELECT COUNT(*) FROM vendor_payments WHERE vendor_invoice_id = $1)::int AS payments,
              (SELECT COUNT(*) FROM payment_run_items i JOIN payment_runs r ON r.id = i.run_id WHERE i.vendor_invoice_id = $1 AND r.status IN ('draft', 'submitted'))::int AS runs`,
      [id]
    )
  ).rows[0];
  assertNothingUnder("vendor bill", [{ count: c.payments, one: "payment", many: "payments" }, { count: c.runs, one: "open payment run", many: "open payment runs" }]);
  await query(`DELETE FROM vendor_invoices WHERE id = $1`, [id]);
}
