import { describe, expect, it, vi } from "vitest";
import type { ProcurementReport } from "@/lib/procurementReports";
import type { PurchaseOrderRow } from "@/lib/purchaseOrders";
import type { VendorInvoiceReportRow } from "@/lib/vendorInvoices";
import type { RecordScope } from "@/lib/orgScope";

// Reports → Procurement report (0.5.29): totals, then every PO and every
// vendor invoice in the period, one row each, only from what this person can
// see (their Team/Project narrowing) and the filters. Made-up data, no
// database.

const po = (over: Partial<PurchaseOrderRow>): PurchaseOrderRow =>
  ({
    id: 1,
    order_date: "2026-11-03",
    vendor_name: "ZZ Vendor",
    product_name: "ZZ Pump",
    quantity: 4,
    quantity_unit: "pcs",
    currency: "OMR",
    status: "ordered",
    expected_arrival: "2026-11-20",
    department_name: "Operations",
    created_by_username: "zz_buyer",
    ...over,
  }) as PurchaseOrderRow;

const invoice: VendorInvoiceReportRow = {
  id: 7,
  purchase_order_id: 12,
  invoice_number: "VI-0042",
  invoice_date: "2026-11-10",
  amount: "500.000",
  vat_type: "out_of_scope",
  vat_rate: "0.00",
  vat_amount: "0.000",
  total: "500.000",
  currency: "OMR",
  due_date: "2026-12-10",
  transaction_id: null,
  created_by: 3,
  created_by_username: "zz_accounts",
  created_at: new Date("2026-11-10T06:00:00Z"),
  status: "approved",
  paid_amount: 200,
  outstanding_balance: 300,
  vendor_name: "ZZ Vendor",
  product_name: "ZZ Pump",
};

const sample: ProcurementReport = {
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  byCurrency: [{ currency: "OMR", poCount: 2, totalSpend: 1517 }],
  pendingCount: 1,
  closedCount: 1,
  totalCount: 2,
  orders: [
    { po: po({ id: 11 }), amount: 517, invoiceCount: 0, invoiced: 0, paid: 0, outstanding: 0 },
    { po: po({ id: 12, status: "closed", order_date: "2026-11-05" }), amount: 1000, invoiceCount: 1, invoiced: 500, paid: 200, outstanding: 300 },
  ],
  invoices: [{ invoice, vendor: "ZZ Vendor", item: "ZZ Pump" }],
};

vi.mock("@/lib/procurementReports", () => ({ computeProcurementReport: vi.fn(async () => sample) }));
vi.mock("@/lib/orgModules", () => ({ canAccessModule: vi.fn(async () => true) }));
vi.mock("@/lib/org", () => ({ getDepartmentById: vi.fn(async (id: number) => ({ id, name: "Operations" })) }));

import { procurementPeriodReport } from "@/lib/reports/periodReports";
import { computeProcurementReport } from "@/lib/procurementReports";
import { ReportInputError, type ReportContext } from "@/lib/reports/context";
import type { ReportTable } from "@/lib/reports/types";

// A Team Lead who sees team 9 and project 3 only.
const SCOPE: RecordScope = { kind: "scoped", projectIds: [3], teamIds: [9] };
const ctx = { recordScope: async () => SCOPE } as unknown as ReportContext;
const build = (extra: Record<string, string> = {}) => procurementPeriodReport.build({ from: "2026-11-01", to: "2026-11-30", ...extra }, ctx);

describe("the Procurement report", () => {
  it("has totals, then every PO, then every vendor invoice, in landscape", async () => {
    const r = await build();
    expect(r.landscape).toBe(true);
    expect(r.sections.map((s) => (s.kind === "profile" ? undefined : s.title))).toEqual([
      "Volume & spend by currency",
      "Purchase orders dated in this period",
      "Vendor invoices dated in this period",
    ]);
    expect(r.summary).toEqual([
      { label: "Purchase orders", value: "2" },
      { label: "Pending (not yet closed)", value: "1" },
      { label: "Closed", value: "1" },
      { label: "PO spend", value: "1,517.000 OMR" },
      { label: "Vendor invoices", value: "1" },
      { label: "Invoiced", value: "500.000 OMR" },
      { label: "Paid", value: "200.000 OMR" },
      { label: "Outstanding", value: "300.000 OMR" },
    ]);
  });

  it("lists each PO with its vendor, item, amount, status, invoices and who created it", async () => {
    const orders = (await build()).sections[1] as ReportTable;
    expect(orders.rows).toEqual([
      expect.objectContaining({ po: "#11", quantity: "4 pcs", amount: "517.000", status: "Ordered", invoiced: null, outstanding: null, created_by: "zz_buyer" }),
      expect.objectContaining({ po: "#12", status: "Closed", invoiced: "500.000", outstanding: "300.000", department: "Operations" }),
    ]);
  });

  it("lists each vendor invoice with its number, dates, PO, amounts and who entered it", async () => {
    const invoices = (await build()).sections[2] as ReportTable;
    expect(invoices.rows).toEqual([
      {
        invoice_number: "VI-0042",
        invoice_date: "2026-11-10",
        due_date: "2026-12-10",
        po: "#12",
        vendor: "ZZ Vendor",
        item: "ZZ Pump",
        amount: "500.000",
        currency: "OMR",
        paid: "200.000",
        outstanding: "300.000",
        created_by: "zz_accounts",
      },
    ]);
  });

  it("puts the totals in the CSV by default, or every PO / every invoice when asked", async () => {
    const totals = await build();
    expect(totals.csv).toBe(totals.sections[0]);
    expect(totals.filenameBase).toBe("procurement-report-2026-11-01-to-2026-11-30");
    const orders = await build({ view: "orders" });
    expect(orders.csv).toBe(orders.sections[1]);
    expect(orders.filenameBase).toBe("procurement-orders-2026-11-01-to-2026-11-30");
    const invoices = await build({ view: "invoices" });
    expect(invoices.csv).toBe(invoices.sections[2]);
    expect(invoices.filenameBase).toBe("procurement-vendor-invoices-2026-11-01-to-2026-11-30");
    await expect(build({ view: "everything" })).rejects.toBeInstanceOf(ReportInputError);
  });

  it("reads only what this person can see in the Purchase orders list, then the filters", async () => {
    vi.mocked(computeProcurementReport).mockClear();
    const r = await build({ status: "in_transit", departmentId: "5" });
    expect(computeProcurementReport).toHaveBeenCalledWith(SCOPE, "2026-11-01", "2026-11-30", { status: "in_transit", departmentId: 5 });
    expect(r.subtitle).toBe("Nov 01, 2026 to Nov 30, 2026 · PO status: In Transit/Customs · Department: Operations");
    vi.mocked(computeProcurementReport).mockClear();
    await build();
    expect(computeProcurementReport).toHaveBeenCalledWith(SCOPE, "2026-11-01", "2026-11-30", { status: null, departmentId: null });
  });

  it("refuses a status or department that isn't one", async () => {
    await expect(build({ status: "lost" })).rejects.toBeInstanceOf(ReportInputError);
    await expect(build({ departmentId: "abc" })).rejects.toBeInstanceOf(ReportInputError);
  });
});
