import { listSalesOrdersForReport, type SalesOrderStatus } from "@/lib/sales";
import { getCustomerById } from "@/lib/customers";
import { canAccessModule } from "@/lib/orgModules";
import { getDepartmentById } from "@/lib/org";
import { formatMoney } from "@/lib/procurementDisplay";
import {
  addTo,
  dateRangeParams,
  describeRange,
  idParam,
  oneOfParam,
  type ReportDefinition,
} from "@/lib/reports/context";
import type { ReportRow, ReportTable } from "@/lib/reports/types";
import { formatAmount } from "@/lib/moneyPrecision";

// "Sales: by customer/period" (first batch, 2026-11-17): sales orders dated
// in a period, totalled per customer and currency (never blended), split
// into open (draft + confirmed) and invoiced. Cancelled orders are counted
// but never added to any amount. Access is the Sales page's: Admin-level or
// a department "sales" viewer.

const STATUSES = ["draft", "confirmed", "invoiced", "cancelled"] as const;
const STATUS_LABELS: Record<SalesOrderStatus, string> = {
  draft: "Draft",
  confirmed: "Confirmed",
  invoiced: "Invoiced",
  cancelled: "Cancelled",
};
const VIEWS = ["customers", "orders"] as const;
type View = (typeof VIEWS)[number];

function perCurrency(totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals, ([c, v]) => formatMoney(v, c)).join(" · ");
}

export const salesReport: ReportDefinition = {
  catalog: {
    key: "sales",
    label: "Sales by customer",
    group: "Sales",
    description:
      "Sales orders in a period, totalled per customer: open (draft and confirmed), invoiced, and cancelled orders counted apart.",
    fields: [
      { key: "from", label: "From", type: "date", required: true, defaultValue: "monthStart" },
      { key: "to", label: "To", type: "date", required: true, defaultValue: "today" },
      {
        key: "status",
        label: "Status",
        type: "select",
        allLabel: "Any status",
        options: STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
      },
      { key: "customerId", label: "Customer", type: "source", source: "customers", allLabel: "All customers" },
      { key: "departmentId", label: "Department", type: "source", source: "departments", allLabel: "All departments" },
      {
        key: "view",
        label: "CSV contents",
        type: "select",
        allLabel: "Totals per customer",
        options: [{ value: "orders", label: "Every order" }],
      },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || canAccessModule(ctx.session, "sales");
  },

  async build(params) {
    const { from, to } = dateRangeParams(params, true);
    const status = oneOfParam<SalesOrderStatus>(params, "status", "Status", STATUSES);
    const customerId = idParam(params, "customerId", "Customer");
    const departmentId = idParam(params, "departmentId", "Department");
    const view: View = oneOfParam<View>(params, "view", "CSV contents", VIEWS) ?? "customers";

    const [orders, customer, department] = await Promise.all([
      listSalesOrdersForReport({ from: from!, to: to!, status, customerId, departmentId }),
      customerId ? getCustomerById(customerId) : Promise.resolve(null),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
    ]);

    const open = new Map<string, number>();
    const invoiced = new Map<string, number>();
    const byCustomer = new Map<
      string,
      { customer: string; currency: string; orders: number; open: number; invoiced: number; cancelled: number }
    >();
    for (const o of orders) {
      const key = `${o.customer_id}|${o.currency}`;
      const g = byCustomer.get(key) ?? { customer: o.customer_name, currency: o.currency, orders: 0, open: 0, invoiced: 0, cancelled: 0 };
      g.orders += 1;
      if (o.status === "cancelled") g.cancelled += 1;
      else if (o.status === "invoiced") {
        g.invoiced += o.total;
        addTo(invoiced, o.currency, o.total);
      } else {
        g.open += o.total;
        addTo(open, o.currency, o.total);
      }
      byCustomer.set(key, g);
    }
    const customerRows: ReportRow[] = [...byCustomer.values()]
      .sort((a, b) => a.customer.localeCompare(b.customer) || a.currency.localeCompare(b.currency))
      .map((g) => ({
        customer: g.customer,
        orders: g.orders,
        open: formatAmount(g.open, g.currency),
        invoiced: formatAmount(g.invoiced, g.currency),
        total: formatAmount(g.open + g.invoiced, g.currency),
        cancelled: g.cancelled,
        currency: g.currency,
      }));

    const customersTable: ReportTable = {
      kind: "table",
      title: "By customer",
      columns: [
        { key: "customer", header: "Customer", type: "text", width: 2.2 },
        { key: "orders", header: "Orders", type: "integer", width: 0.7 },
        { key: "open", header: "Open (draft + confirmed)", type: "money", currencyKey: "currency", width: 1.5 },
        { key: "invoiced", header: "Invoiced", type: "money", currencyKey: "currency", width: 1.4 },
        { key: "total", header: "Total (excl. cancelled)", type: "money", currencyKey: "currency", width: 1.5 },
        { key: "cancelled", header: "Cancelled", type: "integer", width: 0.8 },
        { key: "currency", header: "Currency", type: "text", width: 0.7 },
      ],
      rows: customerRows,
      emptyText: "No sales orders in this period.",
    };
    const ordersTable: ReportTable = {
      kind: "table",
      title: "Orders",
      columns: [
        { key: "order_number", header: "Order", type: "text", width: 1 },
        { key: "date", header: "Date", type: "date", width: 1 },
        { key: "customer", header: "Customer", type: "text", width: 1.8 },
        { key: "status", header: "Status", type: "text", width: 0.9 },
        { key: "items", header: "Lines", type: "integer", width: 0.6 },
        { key: "total", header: "Total", type: "money", currencyKey: "currency", width: 1.3 },
        { key: "currency", header: "Currency", type: "text", width: 0.7 },
        { key: "invoice", header: "Invoice", type: "text", width: 1 },
        { key: "department", header: "Department", type: "text", width: 1.3 },
        { key: "created_by", header: "Created by", type: "text", width: 1 },
      ],
      rows: orders.map((o) => ({
        order_number: o.order_number || `#${o.id}`,
        date: o.order_date,
        customer: o.customer_name,
        status: STATUS_LABELS[o.status],
        items: o.item_count,
        total: formatAmount(o.total, o.currency),
        currency: o.currency,
        invoice: o.invoice_number,
        department: o.department_name,
        created_by: o.created_by_username,
      })),
      emptyText: "No sales orders in this period.",
    };

    return {
      title: "Sales by Customer",
      subtitle: [
        describeRange(from, to, ""),
        `Status: ${status ? STATUS_LABELS[status] : "Any"}`,
        `Customer: ${customer?.name ?? "All"}`,
        `Department: ${department?.name ?? "All"}`,
      ].join(" · "),
      filenameBase: `sales-${view === "orders" ? "orders" : "by-customer"}-${from}-to-${to}`,
      landscape: true,
      summary: [
        { label: "Orders", value: String(orders.length) },
        { label: "Customers", value: String(new Set(orders.map((o) => o.customer_id)).size) },
        { label: "Open value", value: perCurrency(open) },
        { label: "Invoiced", value: perCurrency(invoiced) },
      ],
      sections: [customersTable, ordersTable],
      csv: view === "orders" ? ordersTable : customersTable,
    };
  },
};
