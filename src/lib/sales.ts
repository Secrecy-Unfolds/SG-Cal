import { todayMuscat } from "@/lib/time";
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { insertInvoice } from "@/lib/invoices";
import { getCustomerById } from "@/lib/customers";
import { handOverCustomerOfOrder } from "@/lib/crm";
import { roundMoney } from "@/lib/moneyPrecision";

// Sales module: sales orders over the existing customers and issued invoices.
// Draft -> confirmed -> invoiced, or cancelled from draft/confirmed. Only a
// draft's lines can be edited; invoicing posts a real issued invoice through
// insertInvoice() (lib/invoices.ts) and links it back to the order, in one
// transaction.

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

// v6 Reports page, "Sales by customer" (lib/reports/salesReport.ts): orders
// dated inside [from, to], narrowed by the report's filters. Unscoped beyond
// that, the same as the Sales Orders list (Sales has no Project/Team).
export async function listSalesOrdersForReport(filters: {
  from: string;
  to: string;
  status: SalesOrderStatus | null;
  customerId: number | null;
  departmentId: number | null;
}): Promise<SalesOrderRow[]> {
  const params: unknown[] = [filters.from, filters.to];
  const where = ["so.order_date >= $1::date", "so.order_date <= $2::date"];
  const add = (clause: (n: number) => string, value: unknown) => {
    params.push(value);
    where.push(clause(params.length));
  };
  if (filters.status) add((n) => `so.status = $${n}`, filters.status);
  if (filters.customerId) add((n) => `so.customer_id = $${n}`, filters.customerId);
  if (filters.departmentId) add((n) => `so.department_id = $${n}`, filters.departmentId);
  const res = await query<SalesOrderRow>(
    `${ORDER_SELECT} WHERE ${where.join(" AND ")} ORDER BY so.order_date ASC, so.id ASC`,
    params
  );
  return res.rows;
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

// Line amounts round to the currency's decimals, as invoices' do (0.5.57).
async function insertItems(client: PoolClient, orderId: number, items: SalesOrderItemInput[], currency: string) {
  let sortOrder = 0;
  for (const item of items) {
    await client.query(
      `INSERT INTO sales_order_items (order_id, description, quantity, unit_price, line_amount, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, item.description, item.quantity, item.unitPrice, roundMoney(item.quantity * item.unitPrice, currency), sortOrder]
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
    await insertItems(client, id, input.items, input.currency);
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
  if (!(await getCustomerById(input.customerId))) throw new Error("Customer not found");

  // The draft check is the UPDATE itself (0.4.62, v5 "Half-done and
  // double-run writes" item 7): it takes the order's row lock, so an edit
  // and a Confirm at the same moment run one after the other — before, an
  // edit that read "draft" just before a Confirm could replace a confirmed
  // order's lines.
  const outcome = await withTransaction(async (client): Promise<"OK" | "NOT_DRAFT" | "GONE"> => {
    const res = await client.query(
      `UPDATE sales_orders SET customer_id = $1, currency = $2, order_date = $3, notes = $4, department_id = $5, updated_at = now()
       WHERE id = $6 AND status = 'draft'`,
      [input.customerId, input.currency, input.orderDate, input.notes, input.departmentId, id]
    );
    if (res.rowCount === 0) {
      const cur = await client.query(`SELECT 1 FROM sales_orders WHERE id = $1`, [id]);
      return cur.rows.length > 0 ? "NOT_DRAFT" : "GONE";
    }
    await client.query(`DELETE FROM sales_order_items WHERE order_id = $1`, [id]);
    await insertItems(client, id, input.items, input.currency);
    return "OK";
  });
  if (outcome === "GONE") return false;
  if (outcome === "NOT_DRAFT") throw new Error("NOT_DRAFT");
  return true;
}

// Moves an order along the flow. Each step is one conditional UPDATE on the
// status it expects (0.4.62, v5 "Half-done and double-run writes" item 7),
// so steps racing each other run one after the other on the order's row
// lock and the loser gets BAD_STATUS — before, Confirm and Cancel read the
// status and then wrote unconditionally: a Cancel racing Invoice could mark
// an invoiced order "cancelled" while its invoice lived on, and a Confirm
// racing Cancel could un-cancel it.
export async function applySalesOrderAction(id: number, action: SalesOrderAction, userId: number): Promise<void> {
  if (action === "confirm") {
    // 0.5.113: a confirmed order is real business, so a prospect becomes a
    // customer Accounting can see (lib/crm.ts), in the same transaction.
    const confirmed = await withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE sales_orders o SET status = 'confirmed', updated_at = now()
         WHERE o.id = $1 AND o.status = 'draft' AND EXISTS (SELECT 1 FROM sales_order_items i WHERE i.order_id = o.id)`,
        [id]
      );
      if (res.rowCount === 0) return false;
      await handOverCustomerOfOrder(client, id);
      return true;
    });
    if (!confirmed) throw new Error(await whyStepRefused(id));
    return;
  }

  if (action === "cancel") {
    const res = await query(
      `UPDATE sales_orders SET status = 'cancelled', updated_at = now() WHERE id = $1 AND status IN ('draft', 'confirmed')`,
      [id]
    );
    if (res.rowCount === 0) throw new Error(await whyStepRefused(id));
    return;
  }

  // invoice — one transaction: claim the order (confirmed → invoiced), then
  // create the invoice from its lines and link it. Before, the invoice was
  // created first and the link was conditional, so the losing click of two
  // left an extra, unlinked draft invoice in the Invoices list.
  const invoiced = await withTransaction(async (client) => {
    const claim = await client.query<{ customer_id: number; currency: string }>(
      `UPDATE sales_orders SET status = 'invoiced', updated_at = now() WHERE id = $1 AND status = 'confirmed'
       RETURNING customer_id, currency`,
      [id]
    );
    const order = claim.rows[0];
    if (!order) return false;
    const items = await client.query<Pick<SalesOrderItemRow, "description" | "quantity" | "unit_price">>(
      `SELECT description, quantity, unit_price FROM sales_order_items WHERE order_id = $1 ORDER BY sort_order ASC, id ASC`,
      [id]
    );
    const invoiceId = await insertInvoice(client, {
      customerId: order.customer_id,
      currency: order.currency,
      date: todayMuscat(),
      dueDate: null,
      lineItems: items.rows.map((i) => ({
        description: i.description,
        quantity: Number(i.quantity),
        unitPrice: Number(i.unit_price),
        // 0.5.72: sales prices are before VAT; the draft invoice's lines are
        // standard-rated (0.5.73: a type), editable before it's sent.
        vatType: "standard" as const,
      })),
      createdBy: userId,
    });
    await client.query(`UPDATE sales_orders SET invoice_id = $1 WHERE id = $2`, [invoiceId, id]);
    return true;
  });
  if (!invoiced) throw new Error(await whyStepRefused(id));
}

// After a step's conditional UPDATE matched nothing: which error to report.
async function whyStepRefused(id: number): Promise<"NOT_FOUND" | "BAD_STATUS" | "NO_ITEMS"> {
  const res = await query<{ status: SalesOrderStatus; has_items: boolean }>(
    `SELECT o.status, EXISTS (SELECT 1 FROM sales_order_items i WHERE i.order_id = o.id) AS has_items
     FROM sales_orders o WHERE o.id = $1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return "NOT_FOUND";
  if (row.status === "draft" && !row.has_items) return "NO_ITEMS";
  return "BAD_STATUS";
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
