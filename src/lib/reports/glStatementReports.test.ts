import { describe, expect, it, vi } from "vitest";
import {
  buildBalanceSheet,
  buildGeneralLedger,
  buildProfitAndLoss,
  type ChartAccount,
} from "@/lib/gl/statementsDisplay";
import type { TrialBalance } from "@/lib/gl/glDisplay";

// lib/reports/glStatementReports.ts (0.5.48): the journal's statements as
// downloads. Made-up statements, no database; the PDFs are really drawn.

const chart: ChartAccount[] = [
  { id: 1, code: "1000", name: "Assets", account_type: "asset", parent_id: null, is_group: true },
  { id: 2, code: "1100", name: "Cash and bank", account_type: "asset", parent_id: 1, is_group: true },
  { id: 3, code: "1110", name: "Bank — main account", account_type: "asset", parent_id: 2, is_group: false },
  { id: 4, code: "1990", name: "Suspense — to be cleared", account_type: "asset", parent_id: 1, is_group: false },
  { id: 5, code: "3000", name: "Equity", account_type: "equity", parent_id: null, is_group: true },
  { id: 6, code: "3100", name: "Share capital", account_type: "equity", parent_id: 5, is_group: false },
  { id: 7, code: "4000", name: "Income", account_type: "income", parent_id: null, is_group: true },
  { id: 8, code: "4100", name: "Platform sales", account_type: "income", parent_id: 7, is_group: false },
  { id: 9, code: "6000", name: "Operating expenses", account_type: "expense", parent_id: null, is_group: true },
  { id: 10, code: "6500", name: "Travel and accommodation", account_type: "expense", parent_id: 9, is_group: false },
];

const pl = buildProfitAndLoss({
  chart,
  totals: [
    { account_id: 8, debit: "0", credit: "1200.500" },
    { account_id: 10, debit: "200.250", credit: "0" },
  ],
  from: "2026-01-01",
  to: "2026-11-30",
  baseCurrency: "OMR",
  costCenter: "Team: Sonar",
});
const bs = buildBalanceSheet({
  chart,
  totals: [
    { account_id: 3, debit: "6000", credit: "0" },
    { account_id: 4, debit: "0", credit: "10" },
    { account_id: 6, debit: "0", credit: "5000" },
    { account_id: 8, debit: "0", credit: "1200" },
    { account_id: 10, debit: "210", credit: "0" },
  ],
  thisYear: [{ account_id: 8, debit: "0", credit: "1200" }],
  asOf: "2026-11-30",
  baseCurrency: "OMR",
});
const tb: TrialBalance = {
  asOf: "2026-11-30",
  baseCurrency: "OMR",
  rows: [
    { account_id: 3, code: "1110", name: "Bank — main account", account_type: "asset", debit: 1000.5, credit: 0 },
    { account_id: 8, code: "4100", name: "Platform sales", account_type: "income", debit: 0, credit: 1000.5 },
  ],
  totalDebit: 1000.5,
  totalCredit: 1000.5,
};
const gl = buildGeneralLedger({
  account: chart[9],
  from: "2026-12-01",
  to: "2027-01-31",
  baseCurrency: "OMR",
  opening: { debit: "40", credit: "0" },
  lines: [
    { entry_id: 12, entry_date: "2026-12-03", entry_description: "Flights to Muscat", line_description: "", source_type: "transaction", source_id: 176, debit: "10.125", credit: "0" },
    { entry_id: 19, entry_date: "2027-01-04", entry_description: "Hotel", line_description: "", source_type: "manual", source_id: null, debit: "5", credit: "0" },
  ],
});

const statements = vi.hoisted(() => ({
  profitAndLoss: vi.fn(),
  balanceSheet: vi.fn(),
  generalLedger: vi.fn(),
  trialBalance: vi.fn(),
}));
vi.mock("@/lib/gl/statements", () => ({
  profitAndLoss: statements.profitAndLoss,
  balanceSheet: statements.balanceSheet,
  generalLedger: statements.generalLedger,
}));
vi.mock("@/lib/gl/journal", () => ({ trialBalance: statements.trialBalance }));

import {
  GL_STATEMENT_REPORTS,
  glGeneralLedgerReport,
  glProfitAndLossReport,
  glTrialBalanceReport,
  statementCsv,
} from "@/lib/reports/glStatementReports";
import { ReportInputError, type ReportContext } from "@/lib/reports/context";
import { GlError } from "@/lib/gl/errors";
import { toCsv } from "@/lib/reports/csv";
import { renderReportPdf } from "@/lib/pdf/reportPdf";
import { SAMPLE_STAMP } from "@/lib/pdf/pdfSamples";

const ctx = {} as ReportContext;

describe("the journal statement reports", () => {
  it("are for Admin-level users only", async () => {
    for (const report of Object.values(GL_STATEMENT_REPORTS)) {
      expect(await report.canRun({ isAdmin: true } as ReportContext)).toBe(true);
      expect(await report.canRun({ isAdmin: false } as ReportContext)).toBe(false);
    }
  });

  it("put each statement line in the CSV with its section and group", () => {
    const csv = statementCsv(bs.lines, "OMR");
    expect(csv.rows.map((r) => [r.row, r.section, r.group, r.code, r.account, r.amount])).toEqual([
      ["Account", "Assets", "Cash and bank", "1110", "Bank — main account", "6000.000"],
      ["Subtotal", "Assets", "Cash and bank", "", "Total cash and bank", "6000.000"],
      ["Account", "Assets", "", "1990", "Suspense — to be cleared", "-10.000"],
      ["Total", "Assets", "", "", "Total assets", "5990.000"],
      // A section with nothing in it still shows its zero total.
      ["Total", "Liabilities", "", "", "Total liabilities", "0.000"],
      ["Account", "Equity", "", "3100", "Share capital", "5000.000"],
      ["Account", "Equity", "", "", "Earnings from prior years", "-210.000"],
      ["Account", "Equity", "", "", "Earnings this year", "1200.000"],
      ["Total", "Equity", "", "", "Total equity", "5990.000"],
      ["Result", "", "", "", "Total liabilities and equity", "5990.000"],
    ]);
    // Excel-ready: plain numbers, the currency in its own column.
    expect(toCsv(csv).split("\r\n")[1]).toBe("Account,Assets,Cash and bank,1110,Bank — main account,6000.000,OMR");
  });

  it("read the profit and loss for the dates and cost center asked for", async () => {
    statements.profitAndLoss.mockResolvedValueOnce(pl);
    const r = await glProfitAndLossReport.build({ from: "2026-01-01", to: "2026-11-30", costCenter: "team:4" }, ctx);
    expect(statements.profitAndLoss).toHaveBeenCalledWith("2026-01-01", "2026-11-30", { kind: "team", id: 4 });
    expect(r.subtitle).toMatch(/ · Team: Sonar · Amounts in OMR$/);
    expect(r.summary).toEqual([
      { label: "Total income", value: "1,200.500 OMR" },
      { label: "Total expenses", value: "200.250 OMR" },
      { label: "Net profit", value: "1,000.250 OMR" },
    ]);
    expect(r.sections[0]).toMatchObject({ kind: "statement", currency: "OMR", decimals: 3 });
    expect(r.filenameBase).toBe("profit-and-loss-2026-01-01-to-2026-11-30");
  });

  it("refuse bad input with a plain message", async () => {
    await expect(glProfitAndLossReport.load({ from: "2026-01-01", to: "2026-11-30", costCenter: "branch:1" })).rejects.toThrow(
      new ReportInputError("Cost center is not valid")
    );
    await expect(glProfitAndLossReport.load({ from: "2026-12-01", to: "2026-11-30" })).rejects.toBeInstanceOf(ReportInputError);
    await expect(glProfitAndLossReport.load({ from: "2026-02-30", to: "2026-11-30" })).rejects.toBeInstanceOf(ReportInputError);
    await expect(glTrialBalanceReport.load({})).rejects.toThrow("As at is required");
    await expect(glGeneralLedgerReport.load({ from: "2026-01-01", to: "2026-11-30" })).rejects.toThrow("Choose an account");
    statements.generalLedger.mockRejectedValueOnce(new GlError("This account no longer exists — it may have been deleted.", 404));
    await expect(glGeneralLedgerReport.load({ accountId: "999", from: "2026-01-01", to: "2026-11-30" })).rejects.toThrow(
      new ReportInputError("This account no longer exists — it may have been deleted.")
    );
  });

  it("list the general ledger between its opening and closing balances", async () => {
    statements.generalLedger.mockResolvedValueOnce(gl);
    const r = await glGeneralLedgerReport.build({ accountId: "10", from: "2026-12-01", to: "2027-01-31" }, ctx);
    expect(statements.generalLedger).toHaveBeenCalledWith(10, "2026-12-01", "2027-01-31");
    expect(r.csv.rows.map((x) => [x.date, x.entry, x.description, x.source, x.debit, x.credit, x.balance])).toEqual([
      ["2026-12-01", "", "Opening balance", "", null, null, "40.000"],
      ["2026-12-03", "JE-00012", "Flights to Muscat", "Ledger transaction #176", "10.125", null, "50.125"],
      ["2027-01-01", "", "Start of 2027: the balance starts again at zero (earlier years count in equity)", "", null, null, "0.000"],
      ["2027-01-04", "JE-00019", "Hotel", "Manual", "5.000", null, "5.000"],
      ["2027-01-31", "", "Closing balance", "", null, null, "5.000"],
    ]);
    expect(r.landscape).toBe(true);
    expect(r.filenameBase).toBe("general-ledger-6500-2026-12-01-to-2027-01-31");
  });

  it("give the trial balance a total row, leaving the empty side blank", async () => {
    statements.trialBalance.mockResolvedValueOnce(tb);
    const r = await glTrialBalanceReport.build({ asOf: "2026-11-30" }, ctx);
    expect(statements.trialBalance).toHaveBeenCalledWith("2026-11-30");
    expect(r.csv.rows.map((x) => [x.code, x.account, x.debit, x.credit])).toEqual([
      ["1110", "Bank — main account", "1000.500", null],
      ["4100", "Platform sales", null, "1000.500"],
      ["", "Total", "1000.500", "1000.500"],
    ]);
  });

  it("draw as PDFs", async () => {
    statements.profitAndLoss.mockResolvedValueOnce(pl);
    statements.balanceSheet.mockResolvedValueOnce(bs);
    statements.trialBalance.mockResolvedValueOnce(tb);
    statements.generalLedger.mockResolvedValueOnce(gl);
    const results = [
      await GL_STATEMENT_REPORTS["profit-and-loss"].build({ from: "2026-01-01", to: "2026-11-30" }, ctx),
      await GL_STATEMENT_REPORTS["balance-sheet"].build({ asOf: "2026-11-30" }, ctx),
      await GL_STATEMENT_REPORTS["trial-balance"].build({ asOf: "2026-11-30" }, ctx),
      await GL_STATEMENT_REPORTS["general-ledger"].build({ accountId: "10", from: "2026-12-01", to: "2027-01-31" }, ctx),
    ];
    for (const r of results) {
      const pdf = await renderReportPdf(r, SAMPLE_STAMP);
      expect(pdf.subarray(0, 5).toString("latin1"), r.title).toBe("%PDF-");
    }
  }, 30000);
});
