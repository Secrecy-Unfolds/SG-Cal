import { describe, expect, it } from "vitest";
import {
  buildBalanceSheet,
  buildGeneralLedger,
  buildProfitAndLoss,
  costCenterValue,
  hasAccountLines,
  parseCostCenter,
  yearStart,
  type AccountTotals,
  type ChartAccount,
  type LedgerLineInput,
  type StatementLine,
} from "@/lib/gl/statementsDisplay";

// lib/gl/statementsDisplay.ts (0.5.48): the journal's statements, built from
// made-up account totals over a cut-down copy of the starter chart.

let nextId = 1;
const chart: ChartAccount[] = [];
const ids: Record<string, number> = {};
function add(code: string, name: string, type: ChartAccount["account_type"], parentCode: string | null, isGroup = false) {
  const id = nextId++;
  ids[code] = id;
  chart.push({ id, code, name, account_type: type, parent_id: parentCode ? ids[parentCode] : null, is_group: isGroup });
}
add("1000", "Assets", "asset", null, true);
add("1100", "Cash and bank", "asset", "1000", true);
add("1110", "Bank — main account", "asset", "1100");
add("1120", "Petty cash", "asset", "1100");
add("1200", "Receivables", "asset", "1000", true);
add("1210", "Trade receivables", "asset", "1200");
add("1990", "Suspense — to be cleared", "asset", "1000");
add("2000", "Liabilities", "liability", null, true);
add("2100", "Payables", "liability", "2000", true);
add("2110", "Trade payables", "liability", "2100");
add("2200", "Taxes payable", "liability", "2000", true);
add("2210", "Output VAT payable", "liability", "2200");
add("3000", "Equity", "equity", null, true);
add("3100", "Share capital", "equity", "3000");
add("4000", "Income", "income", null, true);
add("4100", "Platform sales", "income", "4000");
add("4200", "AI services", "income", "4000");
add("4900", "Other income", "income", "4000", true);
add("4910", "Government grants and support", "income", "4900");
add("5000", "Cost of sales", "expense", null, true);
add("5100", "Materials and components used", "expense", "5000");
add("6000", "Operating expenses", "expense", null, true);
add("6100", "Salaries and wages", "expense", "6000");
add("6500", "Travel and accommodation", "expense", "6000");

const t = (code: string, debit: string | number, credit: string | number): AccountTotals => ({ account_id: ids[code], debit, credit });

// "kind depth label amount" per line, easy to read in a failing test.
const show = (lines: StatementLine[]) =>
  lines.map((l) => `${l.kind} ${l.depth} ${l.code ? `${l.code} ` : ""}${l.label}${l.amount === null ? "" : ` ${l.amount}`}`);

describe("buildProfitAndLoss", () => {
  const totals = [
    t("4100", "0.000", "1000.000"),
    t("4910", "0.000", "250.500"),
    t("4200", "10.000", "10.000"), // moved, but nets to zero
    t("5100", "300.000", "0.000"),
    t("6100", "400.250", "0.000"),
    t("6500", "50.000", "20.000"), // a refund nets against the cost
    t("1110", "870.250", "1500.500"), // balance-sheet accounts are ignored
  ];
  const pl = buildProfitAndLoss({ chart, totals, from: "2026-01-01", to: "2026-11-30", baseCurrency: "OMR" });

  it("lists income and expenses under their chart headings, with subtotals and net profit", () => {
    expect(show(pl.lines)).toEqual([
      "section 0 Income",
      "account 1 4100 Platform sales 1000",
      "group 1 Other income",
      "account 2 4910 Government grants and support 250.5",
      "subtotal 1 Total other income 250.5",
      "total 0 Total income 1250.5",
      "section 0 Expenses",
      "group 1 Cost of sales",
      "account 2 5100 Materials and components used 300",
      "subtotal 1 Total cost of sales 300",
      "group 1 Operating expenses",
      "account 2 6100 Salaries and wages 400.25",
      "account 2 6500 Travel and accommodation 30",
      "subtotal 1 Total operating expenses 430.25",
      "total 0 Total expenses 730.25",
      "result 0 Net profit 520.25",
    ]);
    expect(pl.totalIncome).toBe(1250.5);
    expect(pl.totalExpenses).toBe(730.25);
    expect(pl.netProfit).toBe(520.25);
    expect(pl.costCenter).toBeNull();
  });

  it("adds up in thousandths, so totals don't drift", () => {
    const many = Array.from({ length: 10 }, () => t("6500", "0.100", "0"));
    const r = buildProfitAndLoss({ chart, totals: many, from: "2026-01-01", to: "2026-01-31", baseCurrency: "OMR" });
    expect(r.totalExpenses).toBe(1);
    expect(r.netProfit).toBe(-1);
  });

  it("shows a loss as a negative net profit, and zero totals when nothing moved", () => {
    const loss = buildProfitAndLoss({ chart, totals: [t("6100", 5, 0)], from: "2026-01-01", to: "2026-01-31", baseCurrency: "OMR" });
    expect(loss.netProfit).toBe(-5);
    const empty = buildProfitAndLoss({ chart, totals: [], from: "2026-01-01", to: "2026-01-31", baseCurrency: "OMR" });
    expect(hasAccountLines(empty.lines)).toBe(false);
    expect(show(empty.lines)).toEqual([
      "section 0 Income",
      "total 0 Total income 0",
      "section 0 Expenses",
      "total 0 Total expenses 0",
      "result 0 Net profit 0",
    ]);
  });

  it("keeps the cost center's name", () => {
    const r = buildProfitAndLoss({ chart, totals: [], from: "2026-01-01", to: "2026-01-31", baseCurrency: "OMR", costCenter: "Team: Sonar" });
    expect(r.costCenter).toBe("Team: Sonar");
  });
});

describe("buildBalanceSheet", () => {
  // Every entry balances: the debits and credits below are equal overall.
  const thisYear = [t("4100", 0, 600), t("6100", 200, 0)];
  const totals = [
    t("1110", "5000.000", "1200.000"), // 3800 in the bank
    t("1210", "600.000", "0"),
    t("1990", "0", "100.000"), // a credit balance on an asset shows as negative
    t("2110", "0", "1000.000"),
    t("3100", "0", "2000.000"),
    t("4100", "0", "1600.000"), // 1000 before this year, 600 this year
    t("6100", "300.000", "0"), // 100 before this year, 200 this year
  ];
  const bs = buildBalanceSheet({ chart, totals, thisYear, asOf: "2026-11-30", baseCurrency: "OMR" });

  it("shows assets, liabilities and equity under their headings, with earnings in equity", () => {
    expect(show(bs.lines)).toEqual([
      "section 0 Assets",
      "group 1 Cash and bank",
      "account 2 1110 Bank — main account 3800",
      "subtotal 1 Total cash and bank 3800",
      "group 1 Receivables",
      "account 2 1210 Trade receivables 600",
      "subtotal 1 Total receivables 600",
      "account 1 1990 Suspense — to be cleared -100",
      "total 0 Total assets 4300",
      "section 0 Liabilities",
      "group 1 Payables",
      "account 2 2110 Trade payables 1000",
      "subtotal 1 Total payables 1000",
      "total 0 Total liabilities 1000",
      "section 0 Equity",
      "account 1 3100 Share capital 2000",
      "account 1 Earnings from prior years 900",
      "account 1 Earnings this year 400",
      "total 0 Total equity 3300",
      "result 0 Total liabilities and equity 4300",
    ]);
    expect(bs.earningsPriorYears).toBe(900);
    expect(bs.earningsThisYear).toBe(400);
    expect(bs.totalAssets).toBe(4300);
    expect(bs.totalLiabilities).toBe(1000);
    expect(bs.totalEquity).toBe(3300);
    expect(bs.balanced).toBe(true);
    expect(bs.difference).toBe(0);
  });

  it("says when it doesn't balance, and by how much", () => {
    const off = buildBalanceSheet({
      chart,
      totals: [t("1110", "10.000", "0"), t("2110", "0", "9.995")],
      thisYear: [],
      asOf: "2026-11-30",
      baseCurrency: "OMR",
    });
    expect(off.balanced).toBe(false);
    expect(off.difference).toBe(0.005);
  });

  it("leaves out earnings rows that are zero", () => {
    const r = buildBalanceSheet({
      chart,
      totals: [t("1110", 50, 0), t("3100", 0, 50)],
      thisYear: [],
      asOf: "2026-11-30",
      baseCurrency: "OMR",
    });
    expect(show(r.lines).filter((l) => l.includes("Earnings"))).toEqual([]);
    expect(r.balanced).toBe(true);
  });

  it("still shows an account whose group is missing, at the top of its section", () => {
    const orphanChart = [...chart, { id: 999, code: "1500", name: "Loose asset", account_type: "asset" as const, parent_id: 12345, is_group: false }];
    const r = buildBalanceSheet({
      chart: orphanChart,
      totals: [{ account_id: 999, debit: 7, credit: 0 }, t("3100", 0, 7)],
      thisYear: [],
      asOf: "2026-11-30",
      baseCurrency: "OMR",
    });
    expect(show(r.lines).slice(0, 3)).toEqual(["section 0 Assets", "account 1 1500 Loose asset 7", "total 0 Total assets 7"]);
  });
});

describe("buildGeneralLedger", () => {
  const ln = (id: number, date: string, debit: number, credit: number, over: Partial<LedgerLineInput> = {}): LedgerLineInput => ({
    entry_id: id,
    entry_date: date,
    entry_description: `Entry ${id}`,
    line_description: "",
    source_type: "transaction",
    source_id: 100 + id,
    debit,
    credit,
    ...over,
  });
  const account = (code: string) => chart.find((a) => a.code === code)!;

  it("runs a debit-side account from its opening balance to its closing balance", () => {
    const gl = buildGeneralLedger({
      account: account("1110"),
      from: "2026-11-01",
      to: "2026-11-30",
      baseCurrency: "OMR",
      opening: { debit: "1000.000", credit: "250.000" },
      lines: [
        ln(7, "2026-11-03", 100, 0, { line_description: "  " }),
        ln(9, "2026-11-10", 0, 900.5, { source_type: "manual", source_id: null, line_description: "Rent" }),
      ],
    });
    expect(gl.normalSide).toBe("debit");
    expect(gl.opening).toBe(750);
    expect(gl.rows).toEqual([
      { kind: "line", date: "2026-11-03", entryId: 7, entryNumber: "JE-00007", description: "Entry 7", source: "Ledger transaction #107", debit: 100, credit: 0, balance: 850 },
      { kind: "line", date: "2026-11-10", entryId: 9, entryNumber: "JE-00009", description: "Rent", source: "Manual", debit: 0, credit: 900.5, balance: -50.5 },
    ]);
    expect(gl.totalDebit).toBe(100);
    expect(gl.totalCredit).toBe(900.5);
    expect(gl.closing).toBe(-50.5);
  });

  it("runs a credit-side account the other way", () => {
    const gl = buildGeneralLedger({
      account: account("2110"),
      from: "2026-11-01",
      to: "2026-11-30",
      baseCurrency: "OMR",
      opening: { debit: 0, credit: 500 },
      lines: [ln(3, "2026-11-02", 200, 0), ln(4, "2026-11-05", 0, 50)],
    });
    expect(gl.normalSide).toBe("credit");
    expect(gl.opening).toBe(500);
    expect(gl.rows.map((r) => r.balance)).toEqual([300, 350]);
    expect(gl.closing).toBe(350);
  });

  it("starts an income or expense account at zero each new year", () => {
    const gl = buildGeneralLedger({
      account: account("6500"),
      from: "2026-12-01",
      to: "2027-01-31",
      baseCurrency: "OMR",
      opening: { debit: 40, credit: 0 },
      lines: [ln(1, "2026-12-15", 10, 0), ln(2, "2027-01-05", 5, 0)],
    });
    expect(gl.rows.map((r) => `${r.kind} ${r.date} ${r.balance}`)).toEqual([
      "line 2026-12-15 50",
      "year 2027-01-01 0",
      "line 2027-01-05 5",
    ]);
    expect(gl.closing).toBe(5);
    expect(gl.totalDebit).toBe(15);
  });

  it("starts the new year at zero even with no lines in it yet", () => {
    const gl = buildGeneralLedger({
      account: account("4100"),
      from: "2026-12-01",
      to: "2027-01-31",
      baseCurrency: "OMR",
      opening: { debit: 0, credit: 0 },
      lines: [ln(1, "2026-12-15", 0, 80)],
    });
    expect(gl.rows.map((r) => `${r.kind} ${r.balance}`)).toEqual(["line 80", "year 0"]);
    expect(gl.closing).toBe(0);
  });

  it("carries a balance-sheet account across the year end", () => {
    const gl = buildGeneralLedger({
      account: account("1110"),
      from: "2026-12-01",
      to: "2027-01-31",
      baseCurrency: "OMR",
      opening: { debit: 0, credit: 0 },
      lines: [ln(1, "2026-12-15", 80, 0), ln(2, "2027-01-02", 20, 0)],
    });
    expect(gl.rows.map((r) => r.kind)).toEqual(["line", "line"]);
    expect(gl.closing).toBe(100);
  });
});

describe("cost centers and dates", () => {
  it("reads and writes a cost center", () => {
    expect(parseCostCenter("")).toBeNull();
    expect(parseCostCenter(null)).toBeNull();
    expect(parseCostCenter("department:3")).toEqual({ kind: "department", id: 3 });
    expect(parseCostCenter("team:12")).toEqual({ kind: "team", id: 12 });
    expect(parseCostCenter("project:0")).toBe("invalid");
    expect(parseCostCenter("branch:4")).toBe("invalid");
    expect(parseCostCenter("team:4; drop")).toBe("invalid");
    expect(costCenterValue({ kind: "project", id: 5 })).toBe("project:5");
  });

  it("puts the financial year on the calendar year", () => {
    expect(yearStart("2026-11-30")).toBe("2026-01-01");
  });
});
