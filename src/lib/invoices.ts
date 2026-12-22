import { randomBytes } from "crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { getAccountingCustomerById } from "@/lib/customers";
import { lineAmounts, paymentVatPart, vatRateFor, type InvoiceStatus, type VatType } from "@/lib/invoicesDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";
import { roundMoney, thousandths } from "@/lib/moneyPrecision";
import { toMuscatDateInput } from "@/lib/time";
import { insertAuditLog } from "@/lib/auditLog";
import { invoiceReceivedSql, invoiceSubtotalSql, invoiceTotalSql, invoiceVatReceivedSql, invoiceVatSql } from "@/lib/invoiceSql";

export type IssuedInvoiceRow = {
  id: number;
  customer_id: number;
  customer_name: string;
  customer_email: string;
  invoice_number: string;
  currency: string;
  date: string; // "YYYY-MM-DD"
  due_date: string | null;
  // 0.5.75: when the goods or services were supplied, if not on its date.
  supply_date: string | null;
  status: InvoiceStatus;
  access_token: string;
  transaction_id: number | null;
  // 0.5.46: the income account its revenue posts to (General Ledger).
  gl_account_id: number | null;
  // 0.5.72 (A6 part 1): the total due, its lines plus their VAT; `subtotal`
  // is the lines before VAT and `vat` their VAT. Live-computed, never stored.
  total: string;
  subtotal: string;
  vat: string;
  // 0.5.69: what its payments add up to (A4 part 1). An invoice paid the old
  // way (one Mark paid before 0.5.69) has none: invoiceBalance() in
  // lib/invoicesDisplay.ts counts it as paid in full.
  received: string;
  project_id: number | null;
  project_name: string | null;
  team_id: number | null;
  team_name: string | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  updated_at: Date;
};

const INVOICE_SELECT = `
  SELECT i.id, i.customer_id, c.name AS customer_name, c.email AS customer_email,
         i.invoice_number, i.currency, i.date, i.due_date, i.supply_date, i.status, i.access_token, i.transaction_id, i.gl_account_id,
         ${invoiceTotalSql("i")} AS total, ${invoiceSubtotalSql("i")} AS subtotal, ${invoiceVatSql("i")} AS vat,
         ${invoiceReceivedSql("i")} AS received,
         i.project_id, pr.name AS project_name, i.team_id, tm.name AS team_name,
         i.created_by, u.username AS created_by_username, i.created_at, i.updated_at
  FROM issued_invoices i
  JOIN customers c ON c.id = i.customer_id
  LEFT JOIN users u ON u.id = i.created_by
  LEFT JOIN projects pr ON pr.id = i.project_id
  LEFT JOIN teams tm ON tm.id = i.team_id
`;

// No other call site needs the full list (verified by grep) — converts in
// place, no `...Page` sibling needed. v4 per-record narrowing
// (lib/orgScope.ts) — `scope` narrows which invoices a plain Officer/Team
// Lead/Project Head sees; pass `{kind: "all"}` for Admin-level/Manager/
// Director.
export async function listInvoices(
  scope: RecordScope,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<IssuedInvoiceRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = INVOICE_SELECT.replace(
    "FROM issued_invoices i",
    ", COUNT(*) OVER() AS total_count FROM issued_invoices i"
  );
  const scoped = scopeWhereClause(scope, "i", 3);
  const where = scoped ? `WHERE ${scoped.clause}` : "";
  const params = scoped ? [limit, offset, ...scoped.params] : [limit, offset];
  const res = await query<IssuedInvoiceRow & { total_count: string }>(
    `${selectWithCount} ${where} ORDER BY i.date DESC, i.id DESC LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

export async function getInvoiceById(id: number): Promise<IssuedInvoiceRow | null> {
  const res = await query<IssuedInvoiceRow>(`${INVOICE_SELECT} WHERE i.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function getInvoiceByToken(token: string): Promise<IssuedInvoiceRow | null> {
  const res = await query<IssuedInvoiceRow>(`${INVOICE_SELECT} WHERE i.access_token = $1`, [token]);
  return res.rows[0] ?? null;
}

export type InvoiceLineItemRow = {
  id: number;
  invoice_id: number;
  description: string;
  quantity: string;
  unit_price: string;
  line_amount: string; // before VAT
  // 0.5.72: the line's VAT rate (%) and VAT; 0.5.73: its VAT type.
  vat_rate: string;
  vat_amount: string;
  vat_type: VatType;
  sort_order: number;
};

export async function listLineItemsForInvoice(invoiceId: number): Promise<InvoiceLineItemRow[]> {
  const res = await query<InvoiceLineItemRow>(
    `SELECT id, invoice_id, description, quantity, unit_price, line_amount, vat_rate, vat_amount, vat_type, sort_order
     FROM invoice_line_items WHERE invoice_id = $1 ORDER BY sort_order ASC, id ASC`,
    [invoiceId]
  );
  return res.rows;
}

// vatType (0.5.73): the line's VAT type; its rate follows (vatRateFor).
export type LineItemInput = { description: string; quantity: number; unitPrice: number; vatType: VatType };

// On the caller's transaction client (0.4.58): a create or an edit replaces
// the lines together with the header, so a failure part-way through leaves
// the old lines (or no invoice), never a half-replaced set.
// Each line's amount is quantity × unit price, rounded to the currency's
// decimals (0.5.57: to the baisa for the rial, where it was cut to 2).
async function replaceLineItems(client: PoolClient, invoiceId: number, items: LineItemInput[], currency: string): Promise<void> {
  await client.query(`DELETE FROM invoice_line_items WHERE invoice_id = $1`, [invoiceId]);
  let sortOrder = 0;
  for (const item of items) {
    // 0.5.72: the VAT on the line, as the form previews it (lineAmounts).
    const vatRate = vatRateFor(item.vatType);
    const amounts = lineAmounts(item.quantity, item.unitPrice, vatRate, currency);
    await client.query(
      `INSERT INTO invoice_line_items (invoice_id, description, quantity, unit_price, line_amount, vat_rate, vat_amount, vat_type, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [invoiceId, item.description, item.quantity, item.unitPrice, amounts.net, vatRate, amounts.vat, item.vatType, sortOrder]
    );
    sortOrder++;
  }
}

export type InvoiceInput = {
  customerId: number;
  currency: string;
  date: string;
  dueDate: string | null;
  supplyDate?: string | null;
  lineItems: LineItemInput[];
  createdBy: number;
  // v4 per-record narrowing — no natural product/project link on this
  // table, so just an optional explicit tag; defaults to untagged
  // (Department-wide visible), same as every existing row. No picker UI
  // wired to these yet (deliberately deferred to a later phase).
  projectId?: number | null;
  teamId?: number | null;
  // 0.5.46: the income account its revenue posts to; none (a sales order's
  // invoice) posts to Suspense until someone chooses one.
  glAccountId?: number | null;
};

// The inserts alone, on a caller's transaction client — shared by
// createInvoice() and (v5 item 7) a sales order's Invoice step, which must
// create the invoice in the same transaction that claims the order.
// Returns the id only: a pooled read can't see the row before the commit.
// invoice_number is backfilled right after insert — it needs the row's own
// id (format "INV-00042"). access_token is a random, unguessable string
// used only by the public PDF share-link route.
export async function insertInvoice(client: PoolClient, input: InvoiceInput): Promise<number> {
  const accessToken = randomBytes(24).toString("hex");
  const res = await client.query<{ id: number }>(
    `INSERT INTO issued_invoices (customer_id, currency, date, due_date, access_token, created_by, project_id, team_id, gl_account_id, supply_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [
      input.customerId,
      input.currency,
      input.date,
      input.dueDate,
      accessToken,
      input.createdBy,
      input.projectId ?? null,
      input.teamId ?? null,
      input.glAccountId ?? null,
      input.supplyDate ?? null,
    ]
  );
  const id = res.rows[0].id;
  await client.query(`UPDATE issued_invoices SET invoice_number = $1 WHERE id = $2`, [
    `INV-${String(id).padStart(5, "0")}`,
    id,
  ]);
  await replaceLineItems(client, id, input.lineItems, input.currency);
  return id;
}

export async function createInvoice(input: InvoiceInput): Promise<IssuedInvoiceRow> {
  // A prospect Sales hasn't handed over can't be invoiced from Accounting (0.5.113).
  const customer = await getAccountingCustomerById(input.customerId);
  if (!customer) throw new Error("Customer not found");

  const id = await withTransaction((client) => insertInvoice(client, input));
  const created = await getInvoiceById(id);
  if (!created) throw new Error("Failed to load created invoice");
  return created;
}

// Blocked once 'paid' — a paid invoice is a settled financial record, same
// "don't silently change something already reported" precedent as period
// closing. Header + lines in one transaction (0.4.58), and the header
// UPDATE is itself the "not paid" check: it takes the invoice row's lock,
// so an edit and a Mark paid at the same moment run one after the other —
// never a paid invoice whose lines changed after its income was posted.
// null: gone. Throws INVOICE_PAID: paid (now or meanwhile).
export async function updateInvoice(
  id: number,
  input: {
    customerId: number;
    currency: string;
    date: string;
    dueDate: string | null;
    supplyDate?: string | null;
    lineItems: LineItemInput[];
    glAccountId: number | null;
  }
): Promise<IssuedInvoiceRow | null> {
  const outcome = await withTransaction(async (client): Promise<"OK" | "PAID" | "GONE" | "HAS_PAYMENTS"> => {
    const res = await client.query(
      `UPDATE issued_invoices SET customer_id = $1, currency = $2, date = $3, due_date = $4, gl_account_id = $6, supply_date = $7, updated_at = now()
       WHERE id = $5 AND status <> 'paid'
         AND NOT EXISTS (SELECT 1 FROM accounting_transactions r WHERE r.customer_invoice_id = $5)`,
      [input.customerId, input.currency, input.date, input.dueDate, id, input.glAccountId, input.supplyDate ?? null]
    );
    if (res.rowCount === 0) {
      const cur = await client.query<{ status: string }>(`SELECT status FROM issued_invoices WHERE id = $1`, [id]);
      if (!cur.rows[0]) return "GONE";
      return cur.rows[0].status === "paid" ? "PAID" : "HAS_PAYMENTS";
    }
    await replaceLineItems(client, id, input.lineItems, input.currency);
    return "OK";
  });
  if (outcome === "GONE") return null;
  if (outcome === "PAID") throw new Error("INVOICE_PAID");
  if (outcome === "HAS_PAYMENTS") throw new Error("INVOICE_HAS_PAYMENTS");
  return getInvoiceById(id);
}

export async function markInvoiceSent(id: number): Promise<IssuedInvoiceRow | null> {
  await query(`UPDATE issued_invoices SET status = 'sent', updated_at = now() WHERE id = $1 AND status = 'draft'`, [id]);
  return getInvoiceById(id);
}

// Auto-posts an Accounting income transaction — mirrors
// postExpenseForPurchaseOrder()'s direct-insert pattern in lib/accounting.ts
// (always 'approved' immediately, income never goes through the
// expense-approval threshold, and — like PO-received/payroll — posted
// dated today rather than the invoice's own issue date).
//
// A payment towards a customer invoice (0.5.69, A4 part 1): an approved
// income ledger row linked to the invoice (customer_invoice_id), with the
// bank or cash account it came into. One transaction holding the invoice's
// row lock, so two payments at the same moment can't pay more than is due.
// - `amount` null = whatever is still due (Mark paid);
// - a draft invoice becomes sent (a payment means it was issued);
// - covered in full: the invoice becomes paid.
// The route checks the amount's decimals, the account's currency and the
// date against closed periods; the database posts it (lib/gl/postings.ts).
export type InvoicePaymentInput = {
  amount: number | null;
  date: string;
  financialAccountId: number | null;
  note: string;
  actor: { id: number; username: string };
};

export type InvoicePaymentResult =
  | { ok: true; transactionId: number }
  | { ok: false; error: "GONE" | "PAID" | "NOTHING_DUE" | "OVERPAY"; due?: number; currency?: string };

export async function recordInvoicePayment(id: number, input: InvoicePaymentInput): Promise<InvoicePaymentResult> {
  const result = await withTransaction(async (client): Promise<InvoicePaymentResult> => {
    const res = await client.query<{
      status: string;
      currency: string;
      invoice_number: string;
      customer_name: string;
      subtotal: string;
      vat: string;
      total: string;
      received: string;
      vat_received: string;
    }>(
      `SELECT i.status, i.currency, i.invoice_number, c.name AS customer_name,
              ${invoiceSubtotalSql("i")} AS subtotal, ${invoiceVatSql("i")} AS vat, ${invoiceTotalSql("i")} AS total,
              ${invoiceReceivedSql("i")} AS received, ${invoiceVatReceivedSql("i")} AS vat_received
       FROM issued_invoices i JOIN customers c ON c.id = i.customer_id
       WHERE i.id = $1
       FOR UPDATE OF i`,
      [id]
    );
    const inv = res.rows[0];
    if (!inv) return { ok: false, error: "GONE" };
    if (inv.status === "paid") return { ok: false, error: "PAID" };
    const due = thousandths(inv.total) - thousandths(inv.received);
    if (due <= 0) return { ok: false, error: "NOTHING_DUE" };
    const amount = input.amount === null ? due : thousandths(input.amount);
    if (amount <= 0) return { ok: false, error: "NOTHING_DUE" };
    if (amount > due) return { ok: false, error: "OVERPAY", due: due / 1000, currency: inv.currency };

    const note = input.note.trim();
    // 0.5.81: the VAT part is the Tax Authority's, not income; the row holds
    // the part before VAT and the VAT apart, like every ledger row, so the
    // dashboards and totals count only what's SeaGuard's. The rate shown is
    // the invoice's own (its VAT over its lines before VAT).
    const vatPart = paymentVatPart({
      totalTh: thousandths(inv.total),
      vatTh: thousandths(inv.vat),
      receivedTh: thousandths(inv.received),
      vatReceivedTh: thousandths(inv.vat_received),
      paymentTh: amount,
    });
    const subtotal = thousandths(inv.subtotal);
    const rate = vatPart > 0 && subtotal > 0 ? Math.round((thousandths(inv.vat) / subtotal) * 10000) / 100 : null;
    const tx = await client.query<{ id: number }>(
      `INSERT INTO accounting_transactions
         (date, description, amount, vat_amount, vat_rate, taxable, currency, type, category, status, financial_account_id, customer_invoice_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'income', 'Customer invoice', 'approved', $8, $9, $10) RETURNING id`,
      [
        input.date,
        `${inv.invoice_number} — ${inv.customer_name}${note ? ` (${note})` : ""}`,
        (amount - vatPart) / 1000,
        vatPart / 1000,
        rate,
        vatPart > 0,
        inv.currency,
        input.financialAccountId,
        id,
        input.actor.id,
      ]
    );
    const status = amount === due ? "paid" : inv.status === "draft" ? "sent" : inv.status;
    if (status !== inv.status) {
      await client.query(`UPDATE issued_invoices SET status = $1, updated_at = now() WHERE id = $2`, [status, id]);
    }
    return { ok: true, transactionId: tx.rows[0].id };
  });
  if (result.ok) {
    await insertAuditLog({
      entityType: "accounting_transaction",
      entityId: result.transactionId,
      field: "created",
      oldValue: null,
      newValue: `payment towards invoice #${id}; amount=${input.amount ?? "the rest due"}; date=${input.date}`,
      actorId: input.actor.id,
      actorUsername: input.actor.username,
    });
  }
  return result;
}

// Mark paid: whatever is still due, as one payment dated today (Muscat).
// Already paid: the invoice as it is (the same idempotent answer as before);
// null: gone.
export async function markInvoicePaid(
  id: number,
  financialAccountId: number | null = null,
  actor: { id: number; username: string } = { id: 0, username: "" }
): Promise<IssuedInvoiceRow | null> {
  const res = await recordInvoicePayment(id, {
    amount: null,
    date: toMuscatDateInput(new Date()),
    financialAccountId,
    note: "",
    actor,
  });
  if (!res.ok && res.error === "GONE") return null;
  return getInvoiceById(id);
}

// Blocked once 'paid' — same reasoning as updateInvoice(). The
// accounting_transactions row it posted is kept regardless (deleting the
// invoice doesn't apply once paid, so this path never touches it). The
// DELETE itself checks (0.4.58), so a delete racing Mark paid can't remove
// the just-paid invoice and strand its income row.
// 0.5.69: not once it has payments either (A4 part 1).
export async function deleteInvoice(id: number): Promise<void> {
  const res = await query(
    `DELETE FROM issued_invoices WHERE id = $1 AND status <> 'paid'
       AND NOT EXISTS (SELECT 1 FROM accounting_transactions r WHERE r.customer_invoice_id = $1)`,
    [id]
  );
  if (res.rowCount === 0) {
    const current = await getInvoiceById(id);
    if (current) throw new Error(current.status === "paid" ? "INVOICE_PAID" : "INVOICE_HAS_PAYMENTS");
  }
}
