import { randomBytes } from "crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { getCustomerById } from "@/lib/customers";
import type { InvoiceStatus } from "@/lib/invoicesDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { scopeWhereClause, type RecordScope } from "@/lib/orgScope";

export type IssuedInvoiceRow = {
  id: number;
  customer_id: number;
  customer_name: string;
  customer_email: string;
  invoice_number: string;
  currency: string;
  date: string; // "YYYY-MM-DD"
  due_date: string | null;
  status: InvoiceStatus;
  access_token: string;
  transaction_id: number | null;
  total: string; // live-computed sum of line items, never stored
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
         i.invoice_number, i.currency, i.date, i.due_date, i.status, i.access_token, i.transaction_id,
         COALESCE((SELECT SUM(li.line_amount) FROM invoice_line_items li WHERE li.invoice_id = i.id), 0) AS total,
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
  line_amount: string;
  sort_order: number;
};

export async function listLineItemsForInvoice(invoiceId: number): Promise<InvoiceLineItemRow[]> {
  const res = await query<InvoiceLineItemRow>(
    `SELECT id, invoice_id, description, quantity, unit_price, line_amount, sort_order
     FROM invoice_line_items WHERE invoice_id = $1 ORDER BY sort_order ASC, id ASC`,
    [invoiceId]
  );
  return res.rows;
}

export type LineItemInput = { description: string; quantity: number; unitPrice: number };

// On the caller's transaction client (0.4.58): a create or an edit replaces
// the lines together with the header, so a failure part-way through leaves
// the old lines (or no invoice), never a half-replaced set.
async function replaceLineItems(client: PoolClient, invoiceId: number, items: LineItemInput[]): Promise<void> {
  await client.query(`DELETE FROM invoice_line_items WHERE invoice_id = $1`, [invoiceId]);
  let sortOrder = 0;
  for (const item of items) {
    await client.query(
      `INSERT INTO invoice_line_items (invoice_id, description, quantity, unit_price, line_amount, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [invoiceId, item.description, item.quantity, item.unitPrice, item.quantity * item.unitPrice, sortOrder]
    );
    sortOrder++;
  }
}

export type InvoiceInput = {
  customerId: number;
  currency: string;
  date: string;
  dueDate: string | null;
  lineItems: LineItemInput[];
  createdBy: number;
  // v4 per-record narrowing — no natural product/project link on this
  // table, so just an optional explicit tag; defaults to untagged
  // (Department-wide visible), same as every existing row. No picker UI
  // wired to these yet (deliberately deferred to a later phase).
  projectId?: number | null;
  teamId?: number | null;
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
    `INSERT INTO issued_invoices (customer_id, currency, date, due_date, access_token, created_by, project_id, team_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      input.customerId,
      input.currency,
      input.date,
      input.dueDate,
      accessToken,
      input.createdBy,
      input.projectId ?? null,
      input.teamId ?? null,
    ]
  );
  const id = res.rows[0].id;
  await client.query(`UPDATE issued_invoices SET invoice_number = $1 WHERE id = $2`, [
    `INV-${String(id).padStart(5, "0")}`,
    id,
  ]);
  await replaceLineItems(client, id, input.lineItems);
  return id;
}

export async function createInvoice(input: InvoiceInput): Promise<IssuedInvoiceRow> {
  const customer = await getCustomerById(input.customerId);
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
  input: { customerId: number; currency: string; date: string; dueDate: string | null; lineItems: LineItemInput[] }
): Promise<IssuedInvoiceRow | null> {
  const outcome = await withTransaction(async (client): Promise<"OK" | "PAID" | "GONE"> => {
    const res = await client.query(
      `UPDATE issued_invoices SET customer_id = $1, currency = $2, date = $3, due_date = $4, updated_at = now()
       WHERE id = $5 AND status <> 'paid'`,
      [input.customerId, input.currency, input.date, input.dueDate, id]
    );
    if (res.rowCount === 0) {
      const cur = await client.query(`SELECT 1 FROM issued_invoices WHERE id = $1`, [id]);
      return cur.rows.length > 0 ? "PAID" : "GONE";
    }
    await replaceLineItems(client, id, input.lineItems);
    return "OK";
  });
  if (outcome === "GONE") return null;
  if (outcome === "PAID") throw new Error("INVOICE_PAID");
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
// One transaction (0.4.58, v5 "Half-done and double-run writes" item 2):
// the conditional UPDATE claims the invoice (not yet paid → paid) and holds
// its row lock while the income is posted and linked. A second click at the
// same moment waits, then matches nothing and posts nothing — before, two
// clicks both passed a "not paid" read and posted the income twice. The
// total is summed inside the transaction, after the claim, so it's the
// lines as they stand when it's paid. Already paid → the invoice as it is
// (today's idempotent answer); null: gone.
export async function markInvoicePaid(id: number): Promise<IssuedInvoiceRow | null> {
  await withTransaction(async (client) => {
    const claim = await client.query<{ invoice_number: string; currency: string; customer_name: string }>(
      `UPDATE issued_invoices i SET status = 'paid', updated_at = now()
       FROM customers c
       WHERE i.id = $1 AND i.status <> 'paid' AND c.id = i.customer_id
       RETURNING i.invoice_number, i.currency, c.name AS customer_name`,
      [id]
    );
    const inv = claim.rows[0];
    if (!inv) return;
    const sum = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(line_amount), 0) AS total FROM invoice_line_items WHERE invoice_id = $1`,
      [id]
    );
    const tx = await client.query<{ id: number }>(
      `INSERT INTO accounting_transactions (date, description, amount, currency, type, category, status)
       VALUES (CURRENT_DATE, $1, $2, $3, 'income', 'Customer invoice', 'approved') RETURNING id`,
      [`${inv.invoice_number} — ${inv.customer_name}`, sum.rows[0].total, inv.currency]
    );
    await client.query(`UPDATE issued_invoices SET transaction_id = $1 WHERE id = $2`, [tx.rows[0].id, id]);
  });
  return getInvoiceById(id);
}

// Blocked once 'paid' — same reasoning as updateInvoice(). The
// accounting_transactions row it posted is kept regardless (deleting the
// invoice doesn't apply once paid, so this path never touches it). The
// DELETE itself checks (0.4.58), so a delete racing Mark paid can't remove
// the just-paid invoice and strand its income row.
export async function deleteInvoice(id: number): Promise<void> {
  const res = await query(`DELETE FROM issued_invoices WHERE id = $1 AND status <> 'paid'`, [id]);
  if (res.rowCount === 0 && (await getInvoiceById(id))) throw new Error("INVOICE_PAID");
}
