import { listPurchaseOrdersScoped, type POStatus, type PurchaseOrderRow } from "@/lib/purchaseOrders";
import { listVendorInvoicesForReport, type VendorInvoiceReportRow } from "@/lib/vendorInvoices";
import type { RecordScope } from "@/lib/orgScope";
import { computeCapitalNeeded } from "@/lib/procurementDisplay";
import { roundMoney } from "@/lib/moneyPrecision";

// v2 Procurement PDFs — "Procurement reports" item. A reporting view over
// existing purchase_orders data (no new ledger model), same "compute live
// over a chosen period" pattern. Weekly/monthly/quarterly/annual is just
// whatever date range is picked.
//
// 0.5.29 (asked for 2026-11-24: "show more details like each invoice by its
// ID, date, amount, created by"): besides the totals, every purchase order
// dated in the period and every vendor invoice dated in the period, one row
// each. Fed to Reports → Procurement report (lib/reports/periodReports.ts),
// which is also what Procurement → Purchase orders' report download prints.
//
// Data security (asked for 2026-11-24): only what this person can see in the
// Purchase orders list (`scope`, the v4 Team/Project narrowing; Admin-level
// sees everything), narrowed by the report's own filters. A vendor invoice
// is included only when its PO is.

export type ProcurementSpendRow = {
  currency: string;
  poCount: number;
  totalSpend: number;
};

// One PO with what has been invoiced and paid against it so far (all its
// invoices, whatever their date). Amounts are in the PO's currency, the
// same as the PO page's "invoiced total".
export type ProcurementOrderLine = {
  po: PurchaseOrderRow;
  amount: number;
  invoiceCount: number;
  invoiced: number;
  paid: number;
  outstanding: number;
};

// One vendor invoice dated in the period, with its PO's vendor and item.
export type ProcurementInvoiceLine = {
  invoice: VendorInvoiceReportRow;
  vendor: string;
  item: string;
};

export type ProcurementReport = {
  periodStart: string;
  periodEnd: string;
  byCurrency: ProcurementSpendRow[];
  // "pending" = hasn't reached Closure yet, "closed" = has — confirmed
  // definition from docs/erp-v2-roadmap.md's Procurement PDFs item.
  pendingCount: number;
  closedCount: number;
  totalCount: number;
  // Oldest first.
  orders: ProcurementOrderLine[];
  invoices: ProcurementInvoiceLine[];
};

// 0.5.61: rounded to the currency's decimals (the baisa, for the rial).
const round = (n: number, currency: string) => roundMoney(n, currency);

export type ProcurementFilters = { status: POStatus | null; departmentId: number | null };

export async function computeProcurementReport(
  scope: RecordScope,
  periodStart: string,
  periodEnd: string,
  filters: ProcurementFilters = { status: null, departmentId: null }
): Promise<ProcurementReport> {
  const inRange = await listPurchaseOrdersScoped(scope, { from: periodStart, to: periodEnd, ...filters });
  const invoices = await listVendorInvoicesForReport(scope, {
    from: periodStart,
    to: periodEnd,
    poIds: inRange.map((po) => po.id),
    ...filters,
  });

  const byPo = new Map<number, VendorInvoiceReportRow[]>();
  for (const inv of invoices) byPo.set(inv.purchase_order_id, [...(byPo.get(inv.purchase_order_id) ?? []), inv]);

  const map = new Map<string, ProcurementSpendRow>();
  let pendingCount = 0;
  let closedCount = 0;
  const orders: ProcurementOrderLine[] = [];
  for (const po of inRange) {
    const spend = computeCapitalNeeded({
      unitPrice: po.unit_price,
      quantityNeeded: po.quantity,
      shippingCost: po.shipping_cost,
      customsCost: po.customs_cost,
    });
    const row = map.get(po.currency) ?? { currency: po.currency, poCount: 0, totalSpend: 0 };
    row.poCount += 1;
    row.totalSpend += spend;
    map.set(po.currency, row);

    if (po.status === "closed") closedCount += 1;
    else pendingCount += 1;

    const own = byPo.get(po.id) ?? [];
    orders.push({
      po,
      amount: round(spend, po.currency),
      invoiceCount: own.length,
      invoiced: round(own.reduce((s, i) => s + parseFloat(i.total ?? i.amount), 0), po.currency),
      paid: round(own.reduce((s, i) => s + i.paid_amount, 0), po.currency),
      outstanding: round(own.reduce((s, i) => s + i.outstanding_balance, 0), po.currency),
    });
  }

  const dated = invoices
    .filter((inv) => inv.invoice_date >= periodStart && inv.invoice_date <= periodEnd)
    .map((invoice) => ({ invoice, vendor: invoice.vendor_name, item: invoice.product_name }));

  return {
    periodStart,
    periodEnd,
    byCurrency: Array.from(map.values()),
    pendingCount,
    closedCount,
    totalCount: inRange.length,
    orders,
    invoices: dated,
  };
}
