import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AccountingTransactionRow } from "@/lib/accounting";

// 0.5.37: a transaction receipt's storage address never reaches the browser.
// transactionsForBrowser swaps it for the checked link, and the Ledger's list
// API sends only that. Nothing here touches a real database or Blob store.

const STORE = "https://abc.public.blob.vercel-storage.com";

const row = (id: number, attachment_url: string | null): AccountingTransactionRow => ({
  id,
  date: "2026-11-20",
  description: `ZZ transaction ${id}`,
  amount: "12.500",
  currency: "OMR",
  type: "expense",
  category: "ZZ",
  purchase_order_id: null,
  payroll_run_id: null,
  recurring_expense_id: null,
  recurring_income_id: null,
  customer_invoice_id: null,
  financial_account_id: null,
  financial_account_name: null,
  attachment_url,
  taxable: false,
  vat_rate: null,
  vat_amount: null,
  status: "approved",
  decided_by: null,
  decided_by_username: null,
  decided_at: null,
  project_id: null,
  project_name: null,
  team_id: null,
  team_name: null,
  department_id: null,
  department_name: null,
  created_by: 1,
  created_by_username: "zz_admin",
  created_at: new Date("2026-11-20T08:00:00Z"),
  in_closed_period: false,
});

vi.mock("@/lib/db", () => ({
  query: vi.fn(async (sql: string) => {
    if (sql.includes("total_count FROM accounting_transactions")) {
      return {
        rows: [
          { ...row(9, `${STORE}/accounting/9-receipt-x1.png`), total_count: "2" },
          { ...row(8, null), total_count: "2" },
        ],
      };
    }
    return { rows: [] };
  }),
  withTransaction: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ uid: 1, username: "zz_admin", role: "admin" }) }));
vi.mock("@/lib/orgModules", () => ({ canAccessModule: async () => true }));
vi.mock("@/lib/mailer", () => ({
  sendMailInBackground: vi.fn(),
  getAdminLevelRecipientEmails: async () => [],
  getSuperAdminRecipientEmails: async () => [],
}));

import { transactionForBrowser, transactionsForBrowser } from "@/lib/accounting";
import * as transactions from "@/app/api/accounting/transactions/route";

describe("transactionsForBrowser", () => {
  it("swaps a receipt's storage address for the checked link, and leaves no receipt as null", () => {
    const out = transactionsForBrowser([row(9, `${STORE}/accounting/9-receipt-x1.png`), row(8, null)]);
    expect(out.map((t) => t.attachment_url)).toEqual(["/api/files/transaction-receipt/9", null]);
    // Everything else is untouched.
    expect(out[0]).toEqual({ ...row(9, null), attachment_url: "/api/files/transaction-receipt/9" });
    expect(out[1]).toEqual(row(8, null));
  });

  it("never changes the server's own row", () => {
    const real = row(9, `${STORE}/accounting/9-receipt-x1.png`);
    transactionForBrowser(real);
    expect(real.attachment_url).toBe(`${STORE}/accounting/9-receipt-x1.png`);
  });
});

describe("GET /api/accounting/transactions", () => {
  it("returns no storage address, only the checked link", async () => {
    const res = await transactions.GET(new NextRequest("http://localhost/api/accounting/transactions?page=1"));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("blob.vercel-storage.com");
    const data = JSON.parse(text);
    expect(data.total).toBe(2);
    expect(data.transactions.map((t: AccountingTransactionRow) => [t.id, t.attachment_url])).toEqual([
      [9, "/api/files/transaction-receipt/9"],
      [8, null],
    ]);
  });
});
