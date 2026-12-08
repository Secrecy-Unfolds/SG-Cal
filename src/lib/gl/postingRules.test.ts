import { describe, expect, it } from "vitest";
import { validateEntryLines } from "@/lib/gl/glDisplay";
import { GlError } from "@/lib/gl/errors";
import {
  capitalEntryEntries,
  invoiceEntries,
  payoutEntries,
  sameEntry,
  transactionEntries,
  vendorInvoiceEntries,
  vendorPaymentEntries,
  type CapitalEntrySource,
  type InvoiceSource,
  type LiveEntry,
  type SystemAccounts,
  type TransactionSource,
  type VendorInvoiceSource,
} from "@/lib/gl/postingRules";

// lib/gl/postingRules.ts (0.5.45): what a ledger transaction posts.

const SYS: SystemAccounts = {
  bank_default: 1,
  vat_input: 2,
  vat_output: 3,
  suspense: 4,
  inventory: 5,
  salaries_expense: 6,
  materials_expense: 7,
};

function tx(over: Partial<TransactionSource> = {}): TransactionSource {
  return {
    id: 10,
    date: "2026-11-20",
    description: "ZZ office chairs",
    category: "Furniture",
    amount: "100.00",
    currency: "OMR",
    type: "expense",
    status: "approved",
    taxable: false,
    vat_amount: null,
    gl_account_id: 50,
    payroll_run_id: null,
    purchase_order_id: null,
    department_id: 7,
    project_id: null,
    team_id: 9,
    bank_gl_account_id: 30,
    from_invoice: false,
    from_vendor_invoice: false,
    ...over,
  };
}

const sides = (lines: { accountId: number; debit: number; credit: number }[]) =>
  lines.map((l) => [l.accountId, l.debit, l.credit]);

describe("transactionEntries", () => {
  it("posts an approved expense: its account against the bank account it was paid from", () => {
    const [e] = transactionEntries(tx(), SYS);
    expect(e).toMatchObject({ event: "posted", date: "2026-11-20", currency: "OMR", description: "ZZ office chairs" });
    expect(sides(e.lines)).toEqual([
      [50, 100, 0],
      [30, 0, 100],
    ]);
  });

  it("adds Input VAT on an expense, and the bank pays amount + VAT", () => {
    const [e] = transactionEntries(tx({ taxable: true, vat_amount: "5.00" }), SYS);
    expect(sides(e.lines)).toEqual([
      [50, 100, 0],
      [2, 5, 0],
      [30, 0, 105],
    ]);
    expect(validateEntryLines(e.lines)).toBeNull();
  });

  it("posts income into Bank — main when no account was chosen, with Output VAT", () => {
    const [e] = transactionEntries(
      tx({ type: "income", gl_account_id: 60, bank_gl_account_id: null, taxable: true, vat_amount: "7.50", amount: "150" }),
      SYS
    );
    expect(sides(e.lines)).toEqual([
      [1, 157.5, 0],
      [60, 0, 150],
      [3, 0, 7.5],
    ]);
    expect(validateEntryLines(e.lines)).toBeNull();
  });

  it("ignores VAT on a row that isn't taxable", () => {
    const [e] = transactionEntries(tx({ taxable: false, vat_amount: "5.00" }), SYS);
    expect(e.lines).toHaveLength(2);
  });

  it("posts nothing for a pending, rejected or missing row, or one with no amount", () => {
    expect(transactionEntries(tx({ status: "pending" }), SYS)).toEqual([]);
    expect(transactionEntries(tx({ status: "rejected" }), SYS)).toEqual([]);
    expect(transactionEntries(null, SYS)).toEqual([]);
    expect(transactionEntries(tx({ amount: "0" }), SYS)).toEqual([]);
  });

  it("leaves rows a customer or vendor invoice posted to those documents", () => {
    expect(transactionEntries(tx({ from_invoice: true }), SYS)).toEqual([]);
    expect(transactionEntries(tx({ from_vendor_invoice: true }), SYS)).toEqual([]);
  });

  it("posts a payroll salary to Salaries and wages", () => {
    const [e] = transactionEntries(tx({ payroll_run_id: 3, gl_account_id: null, category: "Payroll" }), SYS);
    expect(e.lines[0].accountId).toBe(6);
  });

  // 0.5.50: expensed when bought (inventory before).
  it("posts a purchase-order expense with no account to Materials and components used", () => {
    const [e] = transactionEntries(tx({ purchase_order_id: 4, gl_account_id: null }), SYS);
    expect(e.lines[0].accountId).toBe(7);
  });

  it("posts a row with no account to Suspense, naming its category", () => {
    const [e] = transactionEntries(tx({ gl_account_id: null }), SYS);
    expect(e.lines[0]).toMatchObject({ accountId: 4, description: "No ledger account chosen (category: Furniture)" });
  });

  // 0.5.47: gl_category_map.
  it("posts a row with no account to where its category is mapped", () => {
    const [e] = transactionEntries(tx({ gl_account_id: null, mapped_gl_account_id: 61 }), SYS);
    expect(e.lines[0]).toMatchObject({ accountId: 61, description: "Furniture" });
    const [inc] = transactionEntries(tx({ type: "income", gl_account_id: null, mapped_gl_account_id: 71 }), SYS);
    expect(sides(inc.lines)).toEqual([
      [30, 100, 0],
      [71, 0, 100],
    ]);
  });

  it("lets the row's own account, payroll and the purchase-order rule win over a mapping", () => {
    expect(transactionEntries(tx({ mapped_gl_account_id: 61 }), SYS)[0].lines[0].accountId).toBe(50);
    expect(transactionEntries(tx({ payroll_run_id: 3, mapped_gl_account_id: 61 }), SYS)[0].lines[0].accountId).toBe(6);
    expect(
      transactionEntries(tx({ purchase_order_id: 4, gl_account_id: null, mapped_gl_account_id: 61 }), SYS)[0].lines[0].accountId
    ).toBe(7);
  });

  it("puts the Department, Project and Team tags on every line", () => {
    const [e] = transactionEntries(tx({ taxable: true, vat_amount: "5" }), SYS);
    for (const l of e.lines) expect(l).toMatchObject({ departmentId: 7, projectId: null, teamId: 9 });
  });

  it("falls back to the category, then the type, for the description", () => {
    expect(transactionEntries(tx({ description: "" }), SYS)[0].description).toBe("Furniture");
    expect(transactionEntries(tx({ description: "", category: "" }), SYS)[0].description).toBe("Expense");
  });

  it("refuses when a needed system account is missing", () => {
    expect(() => transactionEntries(tx({ bank_gl_account_id: null }), { ...SYS, bank_default: undefined })).toThrow(GlError);
  });

  it("keeps cents exact", () => {
    const [e] = transactionEntries(tx({ amount: "0.10", taxable: true, vat_amount: "0.01" }), SYS);
    expect(sides(e.lines)).toEqual([
      [50, 0.1, 0],
      [2, 0.01, 0],
      [30, 0, 0.11],
    ]);
  });

  it("keeps baisa exact (0.5.57): 12.345 OMR is not rounded to 12.35", () => {
    const [e] = transactionEntries(tx({ amount: "12.345", taxable: true, vat_amount: "0.617" }), SYS);
    expect(sides(e.lines)).toEqual([
      [50, 12.345, 0],
      [2, 0.617, 0],
      [30, 0, 12.962],
    ]);
    expect(validateEntryLines(e.lines, "OMR")).toBeNull();
  });
});

describe("sameEntry", () => {
  const [desired] = transactionEntries(tx({ taxable: true, vat_amount: "5" }), SYS);
  const live = (over: Partial<LiveEntry> = {}): LiveEntry => ({
    id: 1,
    event: "posted",
    date: "2026-11-20",
    currency: "OMR",
    // As the database returns them: amounts as strings, in another order.
    lines: [
      { accountId: 30, debit: "0.00", credit: "105.00", departmentId: 7, projectId: null, teamId: 9 },
      { accountId: 50, debit: "100.00", credit: "0.00", departmentId: 7, projectId: null, teamId: 9 },
      { accountId: 2, debit: "5.00", credit: "0.00", departmentId: 7, projectId: null, teamId: 9 },
    ],
    ...over,
  });

  it("matches the same entry, whatever the order and descriptions", () => {
    expect(sameEntry(live(), desired)).toBe(true);
    expect(sameEntry(live(), { ...desired, description: "renamed" })).toBe(true);
  });

  it("differs on date, currency, amounts, accounts or tags", () => {
    expect(sameEntry(live({ date: "2026-11-21" }), desired)).toBe(false);
    expect(sameEntry(live({ currency: "USD" }), desired)).toBe(false);
    const lines = live().lines;
    expect(sameEntry(live({ lines: [{ ...lines[0], credit: "104.00" }, ...lines.slice(1)] }), desired)).toBe(false);
    expect(sameEntry(live({ lines: [{ ...lines[0], accountId: 1 }, ...lines.slice(1)] }), desired)).toBe(false);
    expect(sameEntry(live({ lines: [{ ...lines[0], departmentId: 8 }, ...lines.slice(1)] }), desired)).toBe(false);
    expect(sameEntry(live({ lines: lines.slice(1) }), desired)).toBe(false);
  });

  // 0.5.47: deleting a Project or Team clears its tag on the record.
  it("still matches when the record lost a tag, but not when a tag changed", () => {
    const [untagged] = transactionEntries(tx({ taxable: true, vat_amount: "5", department_id: null, team_id: null }), SYS);
    expect(sameEntry(live(), untagged)).toBe(true);
    const [moved] = transactionEntries(tx({ taxable: true, vat_amount: "5", team_id: 10 }), SYS);
    expect(sameEntry(live(), moved)).toBe(false);
    const [added] = transactionEntries(tx({ taxable: true, vat_amount: "5", project_id: 4 }), SYS);
    expect(sameEntry(live(), added)).toBe(false);
  });
});

// 0.5.46: the documents.
const DOCS: SystemAccounts = {
  ...SYS,
  receivables: 11,
  payables: 12,
  owner_contributions: 13,
  bank_loans: 14,
  share_capital: 15,
  investor_loans: 16,
  government_grants: 17,
  distributions: 18,
  interest_expense: 19,
};

describe("invoiceEntries", () => {
  const inv = (over: Partial<InvoiceSource> = {}): InvoiceSource => ({
    id: 3,
    invoice_number: "INV-00003",
    customer_name: "ZZ Port Authority",
    date: "2026-11-10",
    currency: "OMR",
    status: "sent",
    total: "1200.00",
    gl_account_id: 41,
    project_id: 5,
    team_id: null,
    paid_date: "2026-11-25",
    paid_bank_gl_account_id: null,
    ...over,
  });

  it("posts nothing for a draft, or an invoice with no total", () => {
    expect(invoiceEntries(inv({ status: "draft" }), DOCS)).toEqual([]);
    expect(invoiceEntries(inv({ total: "0" }), DOCS)).toEqual([]);
    expect(invoiceEntries(null, DOCS)).toEqual([]);
  });

  it("recognises revenue when sent: receivables against its income account, on the invoice's date", () => {
    const out = invoiceEntries(inv(), DOCS);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ event: "sent", date: "2026-11-10", description: "INV-00003 — ZZ Port Authority" });
    expect(sides(out[0].lines)).toEqual([
      [11, 1200, 0],
      [41, 0, 1200],
    ]);
    expect(out[0].lines[0]).toMatchObject({ projectId: 5 });
  });

  it("once paid, also moves it from receivables to the bank, on the day it was paid", () => {
    const out = invoiceEntries(inv({ status: "paid" }), DOCS);
    expect(out.map((e) => e.event)).toEqual(["sent", "paid"]);
    expect(out[1].date).toBe("2026-11-25");
    expect(sides(out[1].lines)).toEqual([
      [1, 1200, 0],
      [11, 0, 1200],
    ]);
  });

  it("posts revenue with no income account chosen to Suspense", () => {
    const [sent] = invoiceEntries(inv({ gl_account_id: null }), DOCS);
    expect(sent.lines[1]).toMatchObject({ accountId: 4, description: "No income account chosen" });
  });

  // 0.5.72 (A6 part 1): VAT on the invoice goes to Output VAT.
  it("with VAT, puts the total due in receivables, the rest before VAT in revenue and the VAT in Output VAT", () => {
    const [sent] = invoiceEntries(inv({ total: "1260.000", vat: "60.000" }), DOCS);
    expect(sides(sent.lines)).toEqual([
      [11, 1260, 0],
      [41, 0, 1200],
      [3, 0, 60],
    ]);
    expect(validateEntryLines(sent.lines, "OMR")).toBeNull();
    expect(invoiceEntries(inv({ vat: "0" }), DOCS)[0].lines).toHaveLength(2);
  });

  // 0.5.69 (A4 part 1): paid through payments, each payment posts itself.
  it("doesn't post its own payment when it was paid through payments", () => {
    const out = invoiceEntries(inv({ status: "paid", has_payments: true }), DOCS);
    expect(out.map((e) => e.event)).toEqual(["sent"]);
  });

  it("posts a payment towards it as the bank against receivables, not income", () => {
    const [e] = transactionEntries(
      tx({ type: "income", amount: "400", gl_account_id: null, bank_gl_account_id: 77, customer_invoice_id: 3, category: "Customer invoice" }),
      DOCS
    );
    expect(sides(e.lines)).toEqual([
      [77, 400, 0],
      [11, 0, 400],
    ]);
    expect(e.lines[1].description).toBe("");
  });

  // 0.5.81: the row holds 400 before VAT and 20 VAT; the whole 420 clears
  // receivables, with no second Output VAT.
  it("clears receivables with a payment's VAT part too", () => {
    const [e] = transactionEntries(
      tx({ type: "income", amount: "400", vat_amount: "20", taxable: true, gl_account_id: null, bank_gl_account_id: 77, customer_invoice_id: 3, category: "Customer invoice" }),
      DOCS
    );
    expect(sides(e.lines)).toEqual([
      [77, 420, 0],
      [11, 0, 420],
    ]);
  });
});

describe("vendor documents", () => {
  const vi: VendorInvoiceSource = {
    id: 8,
    invoice_number: "V-77",
    date: "2026-11-12",
    amount: "640.00",
    currency: "USD",
    po_id: 21,
    product_name: "ZZ sonar head",
    vendor_name: "ZZ Marine Supply",
    department_id: 2,
    project_id: null,
    team_id: null,
  };

  it("records a vendor invoice: materials used (an expense) against payables, on its date", () => {
    const [e] = vendorInvoiceEntries(vi, DOCS);
    expect(e).toMatchObject({ event: "recorded", date: "2026-11-12", currency: "USD", description: "ZZ sonar head (PO #21, ZZ Marine Supply): invoice V-77" });
    expect(sides(e.lines)).toEqual([
      [7, 640, 0],
      [12, 0, 640],
    ]);
    expect(e.lines[1]).toMatchObject({ departmentId: 2 });
    expect(vendorInvoiceEntries(null, DOCS)).toEqual([]);
  });

  // 0.5.74 (A6 part 3): its VAT goes to Input VAT; payables get the total.
  it("with VAT, debits Input VAT and puts the total owed in payables", () => {
    const [e] = vendorInvoiceEntries({ ...vi, vat_amount: "32.00" }, DOCS);
    expect(sides(e.lines)).toEqual([
      [7, 640, 0],
      [2, 32, 0],
      [12, 0, 672],
    ]);
    expect(validateEntryLines(e.lines, "USD")).toBeNull();
  });

  it("pays a vendor: payables against the bank", () => {
    const [e] = vendorPaymentEntries(
      { id: 4, date: "2026-11-20", amount: "200", currency: "USD", invoice_number: "V-77", po_id: 21, vendor_name: "ZZ Marine Supply", department_id: 2, project_id: null, team_id: null },
      DOCS
    );
    expect(e).toMatchObject({ event: "paid", date: "2026-11-20", description: "Payment to ZZ Marine Supply (PO #21, invoice V-77)" });
    expect(sides(e.lines)).toEqual([
      [12, 200, 0],
      [1, 0, 200],
    ]);
  });

  it("pays a vendor from the bank account chosen (0.5.63)", () => {
    const [e] = vendorPaymentEntries(
      { id: 4, date: "2026-11-20", amount: "200", currency: "USD", invoice_number: "V-77", po_id: 21, vendor_name: "ZZ Marine Supply", department_id: 2, project_id: null, team_id: null, bank_gl_account_id: 77 },
      DOCS
    );
    expect(sides(e.lines)).toEqual([
      [12, 200, 0],
      [77, 0, 200],
    ]);
  });
});

describe("capital", () => {
  const entry = (over: Partial<CapitalEntrySource> = {}): CapitalEntrySource => ({
    id: 6,
    source: "owner",
    amount: "5000",
    currency: "OMR",
    date: "2026-11-01",
    description: "",
    investment_type: null,
    ...over,
  });
  const credited = (c: CapitalEntrySource) => capitalEntryEntries(c, DOCS)[0].lines[1].accountId;

  it("puts money in the bank against where it came from", () => {
    expect(sides(capitalEntryEntries(entry(), DOCS)[0].lines)).toEqual([
      [1, 5000, 0],
      [13, 0, 5000],
    ]);
    expect(credited(entry({ source: "loan" }))).toBe(14);
    expect(credited(entry({ source: "investor", investment_type: "equity" }))).toBe(15);
    expect(credited(entry({ source: "investor", investment_type: "loan" }))).toBe(16);
    expect(credited(entry({ source: "government" }))).toBe(17);
    expect(credited(entry({ source: "grant" }))).toBe(17);
  });

  it("sends what it can't place to Suspense, saying why", () => {
    expect(capitalEntryEntries(entry({ source: "investor" }), DOCS)[0].lines[1]).toMatchObject({
      accountId: 4,
      description: "Investor money with no investment record: equity or a loan?",
    });
    expect(credited(entry({ source: "other" }))).toBe(4);
  });

  it("posts money taken back out the other way round", () => {
    expect(sides(capitalEntryEntries(entry({ amount: "-300" }), DOCS)[0].lines)).toEqual([
      [13, 300, 0],
      [1, 0, 300],
    ]);
    expect(capitalEntryEntries(entry({ amount: "0" }), DOCS)).toEqual([]);
  });

  it("names the entry after its description, else its source", () => {
    expect(capitalEntryEntries(entry({ description: "ZZ seed round" }), DOCS)[0].description).toBe("ZZ seed round");
    expect(capitalEntryEntries(entry({ source: "grant" }), DOCS)[0].description).toBe("Grant");
  });

  // 0.5.49: a loan's payouts are interest (the user's answer, 2026-12-01).
  it("pays a loan's interest as an expense, or distributes on equity, from the bank", () => {
    const payout = { id: 2, amount: "750", currency: "OMR", date: "2026-11-30", investor_name: "ZZ Fund" };
    const [loan] = payoutEntries({ ...payout, investment_type: "loan" }, DOCS);
    expect(sides(loan.lines)).toEqual([
      [19, 750, 0],
      [1, 0, 750],
    ]);
    expect(loan.description).toBe("Interest to ZZ Fund");
    expect(payoutEntries({ ...payout, investment_type: "equity" }, DOCS)[0].lines[0].accountId).toBe(18);
    expect(payoutEntries(null, DOCS)).toEqual([]);
  });

  it("uses the bank account chosen, in and out (0.5.64)", () => {
    expect(sides(capitalEntryEntries(entry({ bank_gl_account_id: 77 }), DOCS)[0].lines)).toEqual([
      [77, 5000, 0],
      [13, 0, 5000],
    ]);
    expect(sides(capitalEntryEntries(entry({ amount: "-300", bank_gl_account_id: 77 }), DOCS)[0].lines)).toEqual([
      [13, 300, 0],
      [77, 0, 300],
    ]);
    const payout = { id: 2, amount: "750", currency: "OMR", date: "2026-11-30", investor_name: "ZZ Fund", investment_type: "equity", bank_gl_account_id: 77 };
    expect(sides(payoutEntries(payout, DOCS)[0].lines)).toEqual([
      [18, 750, 0],
      [77, 0, 750],
    ]);
  });
});

// 0.5.84 (A7): a depreciating asset's cost goes to its equipment account.
import { purchaseDebits } from "@/lib/gl/postingRules";
describe("purchaseDebits", () => {
  const SYS = { materials_expense: 51, retained_earnings: 33 };
  const asset = (accountId: number, cost: string, currency = "OMR", openedWithCost = false) => ({ accountId, cost, currency, openedWithCost });

  it("puts each asset's cost in its account and the rest in materials", () => {
    expect(purchaseDebits(1_050_000, "OMR", [asset(1630, "1000")], SYS)).toEqual([
      { accountId: 1630, th: 1_000_000 },
      { accountId: 51, th: 50_000 },
    ]);
    expect(purchaseDebits(800_000, "OMR", [asset(1630, "500"), asset(1640, "500")], SYS)).toEqual([
      { accountId: 1630, th: 500_000 },
      { accountId: 1640, th: 300_000 },
    ]);
  });

  it("is all materials without assets, Retained earnings for an asset the opening brought in, and the first asset's across currencies", () => {
    expect(purchaseDebits(100_000, "OMR", [], SYS)).toEqual([{ accountId: 51, th: 100_000 }]);
    expect(purchaseDebits(100_000, "OMR", [asset(1630, "100", "OMR", true)], SYS)).toEqual([{ accountId: 33, th: 100_000 }]);
    expect(purchaseDebits(100_000, "USD", [asset(1630, "38.5", "OMR")], SYS)).toEqual([{ accountId: 1630, th: 100_000 }]);
  });
});

// 0.5.90 (A2): a staff member's bill posts once approved.
describe("a bill waiting for approval", () => {
  const SYS = { materials_expense: 51, payables: 21, vat_input: 15 };
  const bill = { id: 1, invoice_number: "ZZ", date: "2026-12-06", amount: "100", currency: "OMR", po_id: 2, product_name: "ZZ", vendor_name: "ZZ", department_id: null, project_id: null, team_id: null };
  it("posts nothing while pending or rejected, and as before once approved", () => {
    expect(vendorInvoiceEntries({ ...bill, status: "pending" }, SYS)).toEqual([]);
    expect(vendorInvoiceEntries({ ...bill, status: "rejected" }, SYS)).toEqual([]);
    expect(vendorInvoiceEntries({ ...bill, status: "approved" }, SYS)).toHaveLength(1);
    expect(vendorInvoiceEntries(bill, SYS)).toHaveLength(1);
  });
});

// 0.5.93: a payroll batch's rows don't post themselves.
describe("a payroll batch's ledger row", () => {
  it("posts nothing (the batch's entries do)", () => {
    expect(transactionEntries(tx({ type: "expense", amount: "500", payroll_run_id: 4, from_payroll_batch: true }), DOCS)).toEqual([]);
    expect(transactionEntries(tx({ type: "expense", amount: "500", payroll_run_id: 4 }), DOCS)).toHaveLength(1);
  });
});
