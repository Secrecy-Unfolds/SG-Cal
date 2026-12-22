import { query } from "@/lib/db";
import { assertNothingUnder } from "@/lib/inUse";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { crmHoldsData } from "@/lib/crm";

export type CustomerRow = {
  id: number;
  name: string;
  contact: string;
  email: string;
  address: string;
  // 0.5.75: the customer's VAT registration number, for a business
  // customer's tax invoice; "" when none.
  vatin: string;
  // 0.5.113: false for a prospect Sales added and hasn't handed over yet:
  // Accounting doesn't see it (lib/crm.ts).
  in_accounting: boolean;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
};

const CUSTOMER_SELECT = `
  SELECT c.id, c.name, c.contact, c.email, c.address, c.vatin, c.in_accounting, c.created_by, u.username AS created_by_username, c.created_at
  FROM customers c
  LEFT JOIN users u ON u.id = c.created_by
`;

// "accounting" (the default): only the customers Accounting has, for its
// own pages, pickers and reports. "all": Sales' pickers, prospects too
// (0.5.113).
export async function listCustomers(scope: "accounting" | "all" = "accounting"): Promise<CustomerRow[]> {
  const res = await query<CustomerRow>(
    `${CUSTOMER_SELECT} ${scope === "accounting" ? "WHERE c.in_accounting" : ""} ORDER BY c.name`
  );
  return res.rows;
}

// Paginated sibling — used only by the Customers sub-tab's UI table (via its
// API route). InvoicesClient's "new invoice" customer picker (and its
// "add a customer first" empty-state check) needs the complete unpaginated
// list, so it keeps receiving whatever page.tsx gets from listCustomers()
// above.
export async function listCustomersPage(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<CustomerRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = CUSTOMER_SELECT.replace("FROM customers c", ", COUNT(*) OVER() AS total_count FROM customers c");
  const res = await query<CustomerRow & { total_count: string }>(
    `${selectWithCount} WHERE c.in_accounting ORDER BY c.name LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getCustomerById(id: number): Promise<CustomerRow | null> {
  const res = await query<CustomerRow>(`${CUSTOMER_SELECT} WHERE c.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Accounting's own lookup (0.5.113): a prospect Sales hasn't handed over
// answers "not found", the same as one that doesn't exist.
export async function getAccountingCustomerById(id: number): Promise<CustomerRow | null> {
  const res = await query<CustomerRow>(`${CUSTOMER_SELECT} WHERE c.id = $1 AND c.in_accounting`, [id]);
  return res.rows[0] ?? null;
}

export async function createCustomer(input: {
  name: string;
  contact: string;
  email: string;
  address: string;
  vatin?: string;
  createdBy: number;
}): Promise<CustomerRow> {
  const res = await query<{ id: number }>(
    `INSERT INTO customers (name, contact, email, address, vatin, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [input.name, input.contact, input.email, input.address, input.vatin ?? "", input.createdBy]
  );
  const created = await getCustomerById(res.rows[0].id);
  if (!created) throw new Error("Failed to load created customer");
  return created;
}

export async function updateCustomer(
  id: number,
  input: { name: string; contact: string; email: string; address: string; vatin?: string }
): Promise<CustomerRow | null> {
  await query(
    `UPDATE customers SET name = $1, contact = $2, email = $3, address = $4,
       vatin = COALESCE($6, vatin) WHERE id = $5`,
    // vatin left out (an import that doesn't have the column) keeps it.
    [input.name, input.contact, input.email, input.address, id, input.vatin ?? null]
  );
  return getCustomerById(id);
}

// Cascades via the schema's FK: issued_invoices.customer_id is ON DELETE
// CASCADE, so this also removes the customer's invoices and their line
// items. The accounting_transactions rows a paid invoice posted are kept
// (same convention as deleting an investor/supporter).
// Refused while the customer has invoices or sales orders (0.5.97,
// lib/inUse.ts): it used to delete their invoices with them.
// 0.5.113: when Sales keeps anything on the customer (people, a filled-in
// profile), it only leaves Accounting's list ("hidden"); Sales still has it.
export async function deleteCustomer(id: number): Promise<"deleted" | "hidden"> {
  const c = (
    await query<{ invoices: number; orders: number }>(
      `SELECT (SELECT COUNT(*) FROM issued_invoices WHERE customer_id = $1)::int AS invoices,
              (SELECT COUNT(*) FROM sales_orders WHERE customer_id = $1)::int AS orders`,
      [id]
    )
  ).rows[0];
  assertNothingUnder("customer", [
    { count: c.invoices, one: "invoice", many: "invoices" },
    { count: c.orders, one: "sales order", many: "sales orders" },
  ]);
  if (await crmHoldsData(id)) {
    await query(`UPDATE customers SET in_accounting = false WHERE id = $1`, [id]);
    return "hidden";
  }
  await query(`DELETE FROM customers WHERE id = $1`, [id]);
  return "deleted";
}
