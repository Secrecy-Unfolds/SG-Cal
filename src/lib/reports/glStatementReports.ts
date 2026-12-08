import { trialBalance } from "@/lib/gl/journal";
import { balanceSheet, generalLedger, profitAndLoss } from "@/lib/gl/statements";
import { isGlError } from "@/lib/gl/errors";
import { formatBase, GL_ACCOUNT_TYPE_LABELS, type TrialBalance } from "@/lib/gl/glDisplay";
import {
  parseCostCenter,
  type BalanceSheet,
  type GeneralLedger,
  type ProfitAndLoss,
  type StatementLine,
} from "@/lib/gl/statementsDisplay";
import { formatDateOnly } from "@/lib/procurementDisplay";
import {
  ReportInputError,
  dateParam,
  dateRangeParams,
  describeRange,
  idParam,
  type ReportContext,
  type ReportDefinition,
  type ReportParams,
} from "@/lib/reports/context";
import type { ReportColumn, ReportResult, ReportRow, ReportTable } from "@/lib/reports/types";

// The journal's statements as reports (0.5.48, docs/erp-v6-roadmap.md "F4
// build plan", slice 4): profit and loss, balance sheet, trial balance and
// the general ledger by account. One definition each serves the Reports
// page (/api/reports/<key>) and Accounting → Statements
// (/api/gl/statements/<statement>), so both downloads are the same file.
// Admin-level only, like the rest of the ledger: it shows every amount,
// unfiltered (Data security rule 3; lib/gl/routeAccess.ts).

const DECIMALS = 3; // the rial's baisa
const amount = (n: number) => n.toFixed(DECIMALS);

// A refusal from lib/gl (a bad date, an account that's gone) is the
// person's input to fix: the routes answer 400 with its message.
async function asInput<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isGlError(err)) throw new ReportInputError(err.message);
    throw err;
  }
}

async function adminOnly(ctx: ReportContext): Promise<boolean> {
  return ctx.isAdmin;
}

function asOfParam(params: ReportParams): string {
  return dateParam(params, "asOf", "As at", true)!;
}

// ---- Profit and loss and balance sheet: the statement lines ----

const STATEMENT_ROW_LABELS: Record<Exclude<StatementLine["kind"], "section" | "group">, string> = {
  account: "Account",
  subtotal: "Subtotal",
  total: "Total",
  result: "Result",
};

// The CSV of a statement: one row per account, subtotal and total, each
// with its section and group, so it can be filtered in Excel.
export function statementCsv(lines: readonly StatementLine[], currency: string): ReportTable {
  const columns: ReportColumn[] = [
    { key: "row", header: "Row", type: "text" },
    { key: "section", header: "Section", type: "text" },
    { key: "group", header: "Group", type: "text" },
    { key: "code", header: "Code", type: "text" },
    { key: "account", header: "Account", type: "text" },
    { key: "amount", header: "Amount", type: "money", currencyKey: "currency", decimals: DECIMALS },
    { key: "currency", header: "Currency", type: "text" },
  ];
  const rows: ReportRow[] = [];
  let section = "";
  const groups: string[] = []; // the open group at each depth
  for (const l of lines) {
    if (l.kind === "section") {
      section = l.label;
      groups.length = 0;
      continue;
    }
    if (l.kind === "group") {
      groups.length = l.depth;
      groups[l.depth] = l.label;
      continue;
    }
    let group = "";
    if (l.kind === "subtotal") {
      group = groups[l.depth] ?? "";
      groups.length = l.depth;
    } else if (l.kind === "account") {
      for (let d = l.depth - 1; d >= 0 && !group; d--) group = groups[d] ?? "";
    }
    rows.push({
      row: STATEMENT_ROW_LABELS[l.kind],
      section: l.kind === "result" ? "" : section,
      group,
      code: l.code ?? "",
      account: l.label,
      amount: amount(l.amount ?? 0),
      currency,
    });
  }
  return { kind: "table", columns, rows };
}

export function profitAndLossResult(pl: ProfitAndLoss): ReportResult {
  const money = (n: number) => formatBase(n, pl.baseCurrency);
  return {
    title: "Profit and Loss",
    subtitle: [describeRange(pl.from, pl.to, ""), pl.costCenter ?? "Whole company", `Amounts in ${pl.baseCurrency}`].join(" · "),
    filenameBase: `profit-and-loss-${pl.from}-to-${pl.to}`,
    summary: [
      { label: "Total income", value: money(pl.totalIncome) },
      { label: "Total expenses", value: money(pl.totalExpenses) },
      { label: "Net profit", value: money(pl.netProfit) },
    ],
    sections: [{ kind: "statement", currency: pl.baseCurrency, decimals: DECIMALS, lines: pl.lines }],
    csv: statementCsv(pl.lines, pl.baseCurrency),
  };
}

export function balanceSheetResult(bs: BalanceSheet): ReportResult {
  const money = (n: number) => formatBase(n, bs.baseCurrency);
  return {
    title: "Balance Sheet",
    subtitle: `As at the end of ${formatDateOnly(bs.asOf)} · Amounts in ${bs.baseCurrency}`,
    filenameBase: `balance-sheet-${bs.asOf}`,
    summary: [
      { label: "Total assets", value: money(bs.totalAssets) },
      { label: "Total liabilities", value: money(bs.totalLiabilities) },
      { label: "Total equity", value: money(bs.totalEquity) },
      { label: "Balances", value: bs.balanced ? "Yes" : `No: off by ${money(bs.difference)}` },
    ],
    sections: [{ kind: "statement", currency: bs.baseCurrency, decimals: DECIMALS, lines: bs.lines }],
    csv: statementCsv(bs.lines, bs.baseCurrency),
  };
}

// ---- Trial balance and general ledger: tables ----

export function trialBalanceResult(tb: TrialBalance): ReportResult {
  const cur = tb.baseCurrency;
  const table: ReportTable = {
    kind: "table",
    columns: [
      { key: "code", header: "Code", type: "text", width: 0.6 },
      { key: "account", header: "Account", type: "text", width: 2.6 },
      { key: "type", header: "Type", type: "text", width: 0.9 },
      { key: "debit", header: "Debit", type: "money", currencyKey: "currency", decimals: DECIMALS, width: 1.3 },
      { key: "credit", header: "Credit", type: "money", currencyKey: "currency", decimals: DECIMALS, width: 1.3 },
      { key: "currency", header: "Currency", type: "text" },
    ],
    rows: [
      ...tb.rows.map((r) => ({
        code: r.code,
        account: r.name,
        type: GL_ACCOUNT_TYPE_LABELS[r.account_type],
        debit: r.debit === 0 ? null : amount(r.debit),
        credit: r.credit === 0 ? null : amount(r.credit),
        currency: cur,
      })),
      ...(tb.rows.length > 0
        ? [{ code: "", account: "Total", type: "", debit: amount(tb.totalDebit), credit: amount(tb.totalCredit), currency: cur }]
        : []),
    ],
    emptyText: "No account has a balance at the end of this day.",
  };
  const agree = Math.round(tb.totalDebit * 1000) === Math.round(tb.totalCredit * 1000);
  return {
    title: "Trial Balance",
    subtitle: `As at the end of ${formatDateOnly(tb.asOf)} · Amounts in ${cur}`,
    filenameBase: `trial-balance-${tb.asOf}`,
    summary: [
      { label: "Total debits", value: formatBase(tb.totalDebit, cur) },
      { label: "Total credits", value: formatBase(tb.totalCredit, cur) },
      { label: "Debits and credits", value: agree ? "Agree" : "Differ" },
    ],
    sections: [table],
    csv: table,
  };
}

export function generalLedgerResult(gl: GeneralLedger): ReportResult {
  const cur = gl.baseCurrency;
  const { account } = gl;
  const blank = { entry: "", source: "", debit: null, credit: null, currency: cur };
  const table: ReportTable = {
    kind: "table",
    columns: [
      { key: "date", header: "Date", type: "date", width: 0.85 },
      { key: "entry", header: "Entry", type: "text", width: 0.75 },
      { key: "description", header: "Description", type: "text", width: 2.6 },
      { key: "source", header: "Posted by", type: "text", width: 1.3 },
      { key: "debit", header: "Debit", type: "money", currencyKey: "currency", decimals: DECIMALS, width: 1.15 },
      { key: "credit", header: "Credit", type: "money", currencyKey: "currency", decimals: DECIMALS, width: 1.15 },
      { key: "balance", header: "Balance", type: "money", currencyKey: "currency", decimals: DECIMALS, width: 1.25 },
      { key: "currency", header: "Currency", type: "text" },
    ],
    rows: [
      { ...blank, date: gl.from, description: "Opening balance", balance: amount(gl.opening) },
      ...gl.rows.map((r) =>
        r.kind === "year"
          ? { ...blank, date: r.date, description: r.description, balance: amount(r.balance) }
          : {
              date: r.date,
              entry: r.entryNumber,
              description: r.description,
              source: r.source,
              debit: r.debit === 0 ? null : amount(r.debit),
              credit: r.credit === 0 ? null : amount(r.credit),
              balance: amount(r.balance),
              currency: cur,
            }
      ),
      { ...blank, date: gl.to, description: "Closing balance", balance: amount(gl.closing) },
    ],
  };
  const money = (n: number) => formatBase(n, cur);
  return {
    title: "General Ledger",
    subtitle: [
      `${account.code} ${account.name}`,
      describeRange(gl.from, gl.to, ""),
      `Amounts in ${cur}, balance as ${gl.normalSide === "debit" ? "debit minus credit" : "credit minus debit"}`,
    ].join(" · "),
    filenameBase: `general-ledger-${account.code}-${gl.from}-to-${gl.to}`,
    landscape: true,
    summary: [
      { label: "Opening balance", value: money(gl.opening) },
      { label: "Total debits", value: money(gl.totalDebit) },
      { label: "Total credits", value: money(gl.totalCredit) },
      { label: "Closing balance", value: money(gl.closing) },
    ],
    sections: [table],
    csv: table,
  };
}

// ---- The four reports ----

async function loadProfitAndLoss(params: ReportParams): Promise<ProfitAndLoss> {
  const { from, to } = dateRangeParams(params, true);
  const costCenter = parseCostCenter(params.costCenter);
  if (costCenter === "invalid") throw new ReportInputError("Cost center is not valid");
  return asInput(() => profitAndLoss(from!, to!, costCenter));
}

async function loadBalanceSheet(params: ReportParams): Promise<BalanceSheet> {
  const asOf = asOfParam(params);
  return asInput(() => balanceSheet(asOf));
}

async function loadTrialBalance(params: ReportParams): Promise<TrialBalance> {
  const asOf = asOfParam(params);
  return asInput(() => trialBalance(asOf));
}

async function loadGeneralLedger(params: ReportParams): Promise<GeneralLedger> {
  const accountId = idParam(params, "accountId", "Account");
  if (accountId === null) throw new ReportInputError("Choose an account");
  const { from, to } = dateRangeParams(params, true);
  return asInput(() => generalLedger(accountId, from!, to!));
}

// A report that also answers with its raw statement (the Statements tab's
// JSON), read with the same checks as its download.
export type GlStatementReport<T> = ReportDefinition & { load(params: ReportParams): Promise<T> };

export const glProfitAndLossReport: GlStatementReport<ProfitAndLoss> = {
  catalog: {
    key: "gl-profit-and-loss",
    label: "Profit and loss",
    group: "Finance",
    description:
      "From the double-entry books, in OMR: income and expense accounts for a period under their chart headings, with subtotals and net profit. Optionally for one Department, Project or Team.",
    fields: [
      { key: "from", label: "From", type: "date", required: true, defaultValue: "yearStart" },
      { key: "to", label: "To", type: "date", required: true, defaultValue: "today" },
      { key: "costCenter", label: "Cost center", type: "source", source: "costCenters", allLabel: "Whole company" },
    ],
  },
  canRun: adminOnly,
  load: loadProfitAndLoss,
  build: async (params) => profitAndLossResult(await loadProfitAndLoss(params)),
};

export const glBalanceSheetReport: GlStatementReport<BalanceSheet> = {
  catalog: {
    key: "gl-balance-sheet",
    label: "Balance sheet",
    group: "Finance",
    description:
      "From the double-entry books, in OMR: assets, liabilities and equity at the end of a day, with this year's and earlier years' earnings in equity, and whether it balances.",
    fields: [{ key: "asOf", label: "As at the end of", type: "date", required: true, defaultValue: "today" }],
  },
  canRun: adminOnly,
  load: loadBalanceSheet,
  build: async (params) => balanceSheetResult(await loadBalanceSheet(params)),
};

export const glTrialBalanceReport: GlStatementReport<TrialBalance> = {
  catalog: {
    key: "gl-trial-balance",
    label: "Trial balance",
    group: "Finance",
    description: "From the double-entry books, in OMR: every account's debit or credit balance at the end of a day, with the totals.",
    fields: [{ key: "asOf", label: "As at the end of", type: "date", required: true, defaultValue: "today" }],
  },
  canRun: adminOnly,
  load: loadTrialBalance,
  build: async (params) => trialBalanceResult(await loadTrialBalance(params)),
};

export const glGeneralLedgerReport: GlStatementReport<GeneralLedger> = {
  catalog: {
    key: "gl-general-ledger",
    label: "General ledger by account",
    group: "Finance",
    description:
      "From the double-entry books, in OMR: one account's opening balance, every journal line in a period with a running balance, and the closing balance.",
    fields: [
      { key: "accountId", label: "Account", type: "source", source: "glAccounts", required: true },
      { key: "from", label: "From", type: "date", required: true, defaultValue: "yearStart" },
      { key: "to", label: "To", type: "date", required: true, defaultValue: "today" },
    ],
  },
  canRun: adminOnly,
  load: loadGeneralLedger,
  build: async (params) => generalLedgerResult(await loadGeneralLedger(params)),
};

// Accounting → Statements' names for them (/api/gl/statements/<name>).
export const GL_STATEMENT_REPORTS = {
  "profit-and-loss": glProfitAndLossReport,
  "balance-sheet": glBalanceSheetReport,
  "trial-balance": glTrialBalanceReport,
  "general-ledger": glGeneralLedgerReport,
} as const;

export type GlStatementName = keyof typeof GL_STATEMENT_REPORTS;

export function isGlStatementName(value: string): value is GlStatementName {
  return Object.prototype.hasOwnProperty.call(GL_STATEMENT_REPORTS, value);
}
