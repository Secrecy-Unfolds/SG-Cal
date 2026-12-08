import { computeProcurementReport } from "@/lib/procurementReports";
import { canAccessModule } from "@/lib/orgModules";
import { getDepartmentById } from "@/lib/org";
import { PO_STATUS_LABELS, type POStatus } from "@/lib/purchaseOrdersDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { addTo, dateRangeParams, describeRange, idParam, oneOfParam, type ReportDefinition } from "@/lib/reports/context";
import type { ReportTable } from "@/lib/reports/types";
import { formatAmount } from "@/lib/moneyPrecision";

// The Procurement period report, which had a PDF before the Reports page,
// listed here so it also comes as CSV. Same data and access rule as its PDF
// route (/api/procurement/reports/pdf), which prints this report since
// 0.5.29. (The old approximate "Financial statement" report that sat here
// went in 0.5.50: the statements come from the General Ledger now,
// lib/reports/glStatementReports.ts.)

// 0.5.61: in the currency's decimals (12.345 OMR), where it was always 2.
const money = (n: number, currency: string) => formatAmount(n, currency);

const PROCUREMENT_VIEWS = ["orders", "invoices"] as const;
const PO_REPORT_STATUSES: POStatus[] = ["ordered", "in_transit", "received", "closed", "cancelled"];
type ProcurementView = (typeof PROCUREMENT_VIEWS)[number];

function perCurrency(totals: Map<string, number>): string {
  if (totals.size === 0) return "—";
  return Array.from(totals, ([c, v]) => formatMoney(v, c)).join(" · ");
}

// Also what Procurement → Purchase orders' "Download procurement report"
// prints (/api/procurement/reports/pdf), so the two are always the same
// report (0.5.29; before, that route had its own totals-only PDF).
// Shows only the POs (and their vendor invoices) this person can see in the
// Purchase orders list, the same Team/Project narrowing (ctx.recordScope),
// then narrowed by the filters below.
export const procurementPeriodReport: ReportDefinition = {
  catalog: {
    key: "procurement",
    label: "Procurement report",
    group: "Procurement",
    description:
      "Purchase orders and vendor invoices dated in a period: totals per currency, then every PO (vendor, item, amount, status, invoiced, outstanding, created by) and every vendor invoice (number, dates, amount, paid, outstanding, created by).",
    fields: [
      { key: "from", label: "From", type: "date", required: true, defaultValue: "monthStart" },
      { key: "to", label: "To", type: "date", required: true, defaultValue: "today" },
      {
        key: "status",
        label: "PO status",
        type: "select",
        allLabel: "Any status",
        options: PO_REPORT_STATUSES.map((s) => ({ value: s, label: PO_STATUS_LABELS[s] })),
      },
      { key: "departmentId", label: "Department", type: "source", source: "departments", allLabel: "All departments" },
      {
        key: "view",
        label: "CSV contents",
        type: "select",
        allLabel: "Totals per currency",
        options: [
          { value: "orders", label: "Every purchase order" },
          { value: "invoices", label: "Every vendor invoice" },
        ],
      },
    ],
  },

  async canRun(ctx) {
    return ctx.isAdmin || canAccessModule(ctx.session, "procurement");
  },

  async build(params, ctx) {
    const { from, to } = dateRangeParams(params, true);
    const status = oneOfParam<POStatus>(params, "status", "PO status", PO_REPORT_STATUSES);
    const departmentId = idParam(params, "departmentId", "Department");
    const view = oneOfParam<ProcurementView>(params, "view", "CSV contents", PROCUREMENT_VIEWS);
    const [report, department] = await Promise.all([
      computeProcurementReport(await ctx.recordScope(), from!, to!, { status, departmentId }),
      departmentId ? getDepartmentById(departmentId) : Promise.resolve(null),
    ]);

    const totalsTable: ReportTable = {
      kind: "table",
      title: "Volume & spend by currency",
      columns: [
        { key: "currency", header: "Currency", type: "text" },
        { key: "po_count", header: "Purchase orders", type: "integer" },
        { key: "spend", header: "Total spend", type: "money", currencyKey: "currency", width: 1.5 },
      ],
      rows: report.byCurrency.map((r) => ({ currency: r.currency, po_count: r.poCount, spend: money(r.totalSpend, r.currency) })),
      emptyText: "No purchase orders in this period.",
    };

    const ordersTable: ReportTable = {
      kind: "table",
      title: "Purchase orders dated in this period",
      // Widths fit "16,012.50 OMR" and "Nov 07, 2026" on one line in landscape.
      columns: [
        { key: "po", header: "PO", type: "text", width: 0.4 },
        { key: "order_date", header: "Order date", type: "date", width: 0.85 },
        { key: "vendor", header: "Vendor", type: "text", width: 1.15 },
        { key: "item", header: "Item", type: "text", width: 1.15 },
        { key: "quantity", header: "Qty", type: "text", width: 0.5 },
        { key: "amount", header: "Amount", type: "money", currencyKey: "currency", width: 0.95 },
        { key: "currency", header: "Currency", type: "text" },
        { key: "status", header: "Status", type: "text", width: 0.85 },
        { key: "expected_arrival", header: "Expected arrival", type: "date", width: 0.85 },
        { key: "invoiced", header: "Invoiced", type: "money", currencyKey: "currency", width: 0.95 },
        { key: "outstanding", header: "Outstanding", type: "money", currencyKey: "currency", width: 1.05 },
        { key: "department", header: "Department", type: "text", width: 0.95 },
        { key: "created_by", header: "Created by", type: "text", width: 0.7 },
      ],
      rows: report.orders.map(({ po, amount, invoiceCount, invoiced, outstanding }) => ({
        po: `#${po.id}`,
        order_date: po.order_date,
        vendor: po.vendor_name,
        item: po.product_name,
        quantity: `${po.quantity} ${po.quantity_unit}`.trim(),
        amount: money(amount, po.currency),
        currency: po.currency,
        status: PO_STATUS_LABELS[po.status] ?? po.status,
        expected_arrival: po.expected_arrival,
        invoiced: invoiceCount > 0 ? money(invoiced, po.currency) : null,
        outstanding: invoiceCount > 0 ? money(outstanding, po.currency) : null,
        department: po.department_name,
        created_by: po.created_by_username,
      })),
      emptyText: "No purchase orders in this period.",
    };

    const invoicesTable: ReportTable = {
      kind: "table",
      title: "Vendor invoices dated in this period",
      columns: [
        { key: "invoice_number", header: "Invoice no.", type: "text", width: 1 },
        { key: "invoice_date", header: "Invoice date", type: "date", width: 0.9 },
        { key: "due_date", header: "Due date", type: "date", width: 0.9 },
        { key: "po", header: "PO", type: "text", width: 0.55 },
        { key: "vendor", header: "Vendor", type: "text", width: 1.4 },
        { key: "item", header: "Item", type: "text", width: 1.5 },
        { key: "amount", header: "Amount (incl. VAT)", type: "money", currencyKey: "currency", width: 1.05 },
        { key: "currency", header: "Currency", type: "text" },
        { key: "paid", header: "Paid", type: "money", currencyKey: "currency", width: 1.05 },
        { key: "outstanding", header: "Outstanding", type: "money", currencyKey: "currency", width: 1.05 },
        { key: "created_by", header: "Created by", type: "text", width: 0.95 },
      ],
      rows: report.invoices.map(({ invoice, vendor, item }) => ({
        invoice_number: invoice.invoice_number,
        invoice_date: invoice.invoice_date,
        due_date: invoice.due_date,
        po: `#${invoice.purchase_order_id}`,
        vendor,
        item,
        amount: money(parseFloat(invoice.total ?? invoice.amount), invoice.currency),
        currency: invoice.currency,
        paid: money(invoice.paid_amount, invoice.currency),
        outstanding: money(invoice.outstanding_balance, invoice.currency),
        created_by: invoice.created_by_username,
      })),
      emptyText: "No vendor invoices dated in this period.",
    };

    const spend = new Map<string, number>();
    for (const r of report.byCurrency) addTo(spend, r.currency, r.totalSpend);
    const invoiced = new Map<string, number>();
    const paid = new Map<string, number>();
    const outstanding = new Map<string, number>();
    for (const { invoice } of report.invoices) {
      addTo(invoiced, invoice.currency, parseFloat(invoice.total ?? invoice.amount));
      addTo(paid, invoice.currency, invoice.paid_amount);
      addTo(outstanding, invoice.currency, invoice.outstanding_balance);
    }

    return {
      title: "Procurement Report",
      subtitle: [
        describeRange(from, to, ""),
        `PO status: ${status ? PO_STATUS_LABELS[status] : "Any"}`,
        `Department: ${department?.name ?? "All"}`,
      ].join(" · "),
      filenameBase:
        view === "orders"
          ? `procurement-orders-${from}-to-${to}`
          : view === "invoices"
            ? `procurement-vendor-invoices-${from}-to-${to}`
            : `procurement-report-${from}-to-${to}`,
      landscape: true,
      summary: [
        { label: "Purchase orders", value: String(report.totalCount) },
        { label: "Pending (not yet closed)", value: String(report.pendingCount) },
        { label: "Closed", value: String(report.closedCount) },
        { label: "PO spend", value: perCurrency(spend) },
        { label: "Vendor invoices", value: String(report.invoices.length) },
        { label: "Invoiced", value: perCurrency(invoiced) },
        { label: "Paid", value: perCurrency(paid) },
        { label: "Outstanding", value: perCurrency(outstanding) },
      ],
      sections: [totalsTable, ordersTable, invoicesTable],
      csv: view === "orders" ? ordersTable : view === "invoices" ? invoicesTable : totalsTable,
    };
  },
};
