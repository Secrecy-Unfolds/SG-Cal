import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { createInvoice } from "@/lib/invoices";
import { getCustomerById } from "@/lib/customers";

// Sales module: sales orders over the existing customers and issued invoices.
// Draft -> confirmed -> invoiced, or cancelled from draft/confirmed. Only a
// draft's lines can be edited; invoicing posts a real issued invoice through
// createInvoice() and links it back to the order.

export type SalesOrderStatus = "draft" | "confirmed" | "invoiced" | "cancelled";
export type SalesOrderAction = "confirm" | "cancel" | "invoice";

export type SalesOrderItemInput = { description: string; quantity: number; unitPrice: number };

export type SalesOrderRow = {
  id: number;
  order_number: string;
  customer_id: number;
  customer_name: string;
  status: SalesOrderStatus;
  currency: string;
  order_date: string;
  notes: string;
  invoice_id: number | null;
  invoice_number: string | null;
  total: number;
  item_count: number;
  // Org-hierarchy dashboard redesign — the department this order is
  // attributed to. Sales has no Project/Team concept, so this is always
  // the explicit value picked at creation, never derived; null means
  // unattributed (created before this column existed and never tagged).
  department_id: number | null;
  department_name: string | null;
  created_by_username: string | null;
  created_at: Date;
};

export type SalesOrderItemRow = {
  id: number;
  order_id: number;
  description: string;
  quantity: number;
  unit_price: number;
  line_amount: number;
  sort_order: number;
};

const ORDER_SELECT = `
  SELECT so.id, so.order_number, so.customer_id, c.name AS customer_name, so.status, so.currency,
         to_char(so.order_date, 'YYYY-MM-DD') AS order_date, so.notes, so.invoice_id,
         i.invoice_number,
         COALESCE((SELECT SUM(li.line_amount) FROM sales_order_items li WHERE li.order_id = so.id), 0)::float8 AS total,
         (SELECT COUNT(*)::int FROM sales_order_items li WHERE li.order_id = so.id) AS item_count,
         so.department_id, dept.name AS department_name,
         u.username AS created_by_username, so.created_at
  FROM sales_orders so
  JOIN customers c ON c.id = so.customer_id
  LEFT JOIN issued_invoices i ON i.id = so.invoice_id
  LEFT JOIN users u ON u.id = so.created_by
  LEFT JOIN departments dept ON dept.id = so.department_id
`;

export async function listSalesOrdersPage(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<SalesOrderRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = ORDER_SELECT.replace("FROM sales_orders so", ", COUNT(*) OVER() AS total_count FROM sales_orders so");
  const res = await query<SalesOrderRow & { total_count: string }>(
    `${selectWithCount} ORDER BY so.order_date DESC, so.id DESC LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getSalesOrderById(
  id: number
): Promise<{ order: SalesOrderRow; items: SalesOrderItemRow[] } | null> {
  const res = await query<SalesOrderRow>(`${ORDER_SELECT} WHERE so.id = $1`, [id]);
  const order = res.rows[0];
  if (!order) return null;
  const items = await query<SalesOrderItemRow>(
    `SELECT id, order_id, description, quantity::float8 AS quantity, unit_price::float8 AS unit_price,
            line_amount::float8 AS line_amount, sort_order
     FROM sales_order_items WHERE order_id = $1 ORDER BY sort_order ASC, id ASC`,
    [id]
  );
  return { order, items: items.rows };
}

async function insertItems(client: PoolClient, orderId: number, items: SalesOrderItemInput[]) {
  let sortOrder = 0;
  for (const item of items) {
    await client.query(
      `INSERT INTO sales_order_items (order_id, description, quantity, unit_price, line_amount, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, item.description, item.quantity, item.unitPrice, item.quantity * item.unitPrice, sortOrder]
    );
    sortOrder++;
  }
}

export async function createSalesOrder(
  input: {
    customerId: number;
    currency: string;
    orderDate: string;
    notes: string;
    items: SalesOrderItemInput[];
    departmentId: number | null;
  },
  createdBy: number
): Promise<number> {
  if (!(await getCustomerById(input.customerId))) throw new Error("Customer not found");
  return withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO sales_orders (customer_id, currency, order_date, notes, created_by, department_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [input.customerId, input.currency, input.orderDate, input.notes, createdBy, input.departmentId]
    );
    const id = res.rows[0].id;
    await client.query(`UPDATE sales_orders SET order_number = $1 WHERE id = $2`, [`SO-${String(id).padStart(5, "0")}`, id]);
    await insertItems(client, id, input.items);
    return id;
  });
}

// Only a draft can be edited. Returns null if the order doesn't exist, and
// throws NOT_DRAFT for any other status.
export async function updateSalesOrderDraft(
  id: number,
  input: {
    customerId: number;
    currency: string;
    orderDate: string;
    notes: string;
    items: SalesOrderItemInput[];
    departmentId: number | null;
  }
): Promise<boolean> {
  const current = await query<{ status: SalesOrderStatus }>(`SELECT status FROM sales_orders WHERE id = $1`, [id]);
  if (!current.rows[0]) return false;
  if (current.rows[0].status !== "draft") throw new Error("NOT_DRAFT");
  if (!(await getCustomerById(input.customerId))) throw new Error("Customer not found");

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE sales_orders SET customer_id = $1, currency = $2, order_date = $3, notes = $4, department_id = $5, updated_at = now() WHERE id = $6`,
      [input.customerId, input.currency, input.orderDate, input.notes, input.departmentId, id]
    );
    await client.query(`DELETE FROM sales_order_items WHERE order_id = $1`, [id]);
    await insertItems(client, id, input.items);
  });
  return true;
}

// Moves an order along the flow. Each step checks the status it expects, so a
// stale or repeated click can't run a step twice.
export async function applySalesOrderAction(id: number, action: SalesOrderAction, userId: number): Promise<void> {
  const detail = await getSalesOrderById(id);
  if (!detail) throw new Error("NOT_FOUND");
  const { order, items } = detail;

  if (action === "confirm") {
    if (order.status !== "draft") throw new Error("BAD_STATUS");
    if (items.length === 0) throw new Error("NO_ITEMS");
    await query(`UPDATE sales_orders SET status = 'confirmed', updated_at = now() WHERE id = $1`, [id]);
    return;
  }

  if (action === "cancel") {
    if (order.status !== "draft" && order.status !== "confirmed") throw new Error("BAD_STATUS");
    await query(`UPDATE sales_orders SET status = 'cancelled', updated_at = now() WHERE id = $1`, [id]);
    return;
  }

  // invoice
  if (order.status !== "confirmed") throw new Error("BAD_STATUS");
  const invoice = await createInvoice({
    customerId: order.customer_id,
    currency: order.currency,
    date: new Date().toISOString().slice(0, 10),
    dueDate: null,
    lineItems: items.map((i) => ({ description: i.description, quantity: i.quantity, unitPrice: i.unit_price })),
    createdBy: userId,
  });
  // Conditional on status, so a concurrent second invoice click can't link
  // a second invoice to the same order.
  const linked = await query(
    `UPDATE sales_orders SET status = 'invoiced', invoice_id = $1, updated_at = now()
     WHERE id = $2 AND status = 'confirmed'`,
    [invoice.id, id]
  );
  if (linked.rowCount === 0) throw new Error("BAD_STATUS");
}

// ---- Dashboard ----
// Money is always grouped by currency. Totals across currencies would mix
// units, and the Accounting currency-blend layer is a separate, opt-in view.

export type SalesStatusTotal = { status: SalesOrderStatus; currency: string; count: number; total: number };
export type SalesTopCustomer = { customer_id: number; customer_name: string; currency: string; orders: number; total: number };

export type SalesDashboardData = {
  byStatus: SalesStatusTotal[];
  thisMonth: { currency: string; count: number; total: number }[];
  topCustomers: SalesTopCustomer[];
  recentOrders: SalesOrderRow[];
};

export async function getSalesDashboard(): Promise<SalesDashboardData> {
  const [statusRes, monthRes, customerRes, recent] = await Promise.all([
    query<SalesStatusTotal>(
      `SELECT so.status, so.currency, COUNT(DISTINCT so.id)::int AS count,
              COALESCE(SUM(li.line_amount), 0)::float8 AS total
       FROM sales_orders so
       LEFT JOIN sales_order_items li ON li.order_id = so.id
       GROUP BY so.status, so.currency`
    ),
    query<{ currency: string; count: number; total: number }>(
      `SELECT so.currency, COUNT(DISTINCT so.id)::int AS count, COALESCE(SUM(li.line_amount), 0)::float8 AS total
       FROM sales_orders so
       LEFT JOIN sales_order_items li ON li.order_id = so.id
       WHERE so.status <> 'cancelled' AND so.order_date >= date_trunc('month', current_date)
       GROUP BY so.currency`
    ),
    query<SalesTopCustomer>(
      `SELECT c.id AS customer_id, c.name AS customer_name, so.currency,
              COUNT(DISTINCT so.id)::int AS orders, COALESCE(SUM(li.line_amount), 0)::float8 AS total
       FROM sales_orders so
       JOIN customers c ON c.id = so.customer_id
       LEFT JOIN sales_order_items li ON li.order_id = so.id
       WHERE so.status = 'invoiced'
       GROUP BY c.id, c.name, so.currency
       ORDER BY total DESC
       LIMIT 5`
    ),
    listSalesOrdersPage(1, 8),
  ]);

  return {
    byStatus: statusRes.rows,
    thisMonth: monthRes.rows,
    topCustomers: customerRes.rows,
    recentOrders: recent.rows,
  };
}
