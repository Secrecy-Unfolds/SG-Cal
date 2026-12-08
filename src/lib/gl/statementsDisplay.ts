// Financial statements from the journal (0.5.48, docs/erp-v6-roadmap.md
// "F4 build plan", slice 4): profit and loss, balance sheet and the general
// ledger by account. Client-safe and pure: lib/gl/statements.ts reads the
// sums from the database and these turn them into statements. Every amount
// is in the base currency (rial, 3 decimals), added up in whole thousandths
// so totals never drift.

import { entryNumber, normalSide, sourceRef, type GlAccountType } from "@/lib/gl/glDisplay";

// The chart as the statements need it: groups are headings (is_group), and
// an account sits under its group through parent_id.
export type ChartAccount = {
  id: number;
  code: string;
  name: string;
  account_type: GlAccountType;
  parent_id: number | null;
  is_group: boolean;
};

// One account's base-currency debits and credits over a period. pg returns
// NUMERIC as a string ("125.500").
export type AccountTotals = { account_id: number; debit: string | number; credit: string | number };

// One row of a statement, in reading order:
//   section   "Income", "Assets" ...
//   group     a chart heading ("Cash and bank")
//   account   an account with its amount
//   subtotal  "Total cash and bank"
//   total     "Total income"
//   result    "Net profit", "Total liabilities and equity"
export type StatementLineKind = "section" | "group" | "account" | "subtotal" | "total" | "result";

export type StatementLine = {
  kind: StatementLineKind;
  // Indent level: 0 for sections and their totals.
  depth: number;
  label: string;
  code: string | null;
  accountId: number | null;
  amount: number | null; // null on headings
};

// Optional cost-center filter on the profit and loss (A8): the Department,
// Project or Team tag on the journal lines.
export type CostCenterKind = "department" | "project" | "team";
export type CostCenter = { kind: CostCenterKind; id: number };

export const COST_CENTER_LABELS: Record<CostCenterKind, string> = {
  department: "Department",
  project: "Project",
  team: "Team",
};

// "department:3" is how a cost center travels in a URL or a select.
export function costCenterValue(cc: CostCenter): string {
  return `${cc.kind}:${cc.id}`;
}

// null for "" (the whole company), "invalid" for anything else unreadable.
export function parseCostCenter(value: string | null | undefined): CostCenter | null | "invalid" {
  const text = (value ?? "").trim();
  if (text === "") return null;
  const m = /^(department|project|team):([1-9]\d{0,9})$/.exec(text);
  if (!m) return "invalid";
  return { kind: m[1] as CostCenterKind, id: Number(m[2]) };
}

// The financial year is the calendar year.
export function yearStart(date: string): string {
  return `${date.slice(0, 4)}-01-01`;
}

const th = (v: string | number): number => {
  const n = typeof v === "string" ? parseFloat(v) : v;
  return Number.isFinite(n) ? Math.round(n * 1000) : 0;
};

// An account's balance on its normal side: debit minus credit for assets and
// expenses, credit minus debit for liabilities, equity and income.
function normalAmounts(chart: readonly ChartAccount[], totals: readonly AccountTotals[]): Map<number, number> {
  const type = new Map(chart.map((a) => [a.id, a.account_type]));
  const out = new Map<number, number>();
  for (const t of totals) {
    const accountType = type.get(t.account_id);
    if (!accountType) continue;
    const net = th(t.debit) - th(t.credit);
    out.set(t.account_id, (out.get(t.account_id) ?? 0) + (normalSide(accountType) === "debit" ? net : -net));
  }
  return out;
}

// "Total cash and bank"; an acronym-like name keeps its capitals.
function totalLabel(name: string): string {
  const keepCase = name.length > 1 && name[1] === name[1].toUpperCase() && name[1] !== name[1].toLowerCase();
  return `Total ${keepCase ? name : name.charAt(0).toLowerCase() + name.slice(1)}`;
}

const line = (kind: StatementLineKind, depth: number, label: string, amountTh: number | null, account?: ChartAccount): StatementLine => ({
  kind,
  depth,
  label,
  code: account?.code ?? null,
  accountId: account?.id ?? null,
  amount: amountTh === null ? null : amountTh / 1000,
});

// One section of a statement (all accounts of `types`) under its chart
// headings. A group with nothing to show is left out, and so is an account
// whose amount is zero. When the section has a single top heading
// ("Income" under Income), that heading is the section itself, so its
// accounts and sub-groups sit straight under the section. `extra` rows
// (the balance sheet's earnings) go last, before the total.
function buildSection(
  chart: readonly ChartAccount[],
  amounts: ReadonlyMap<number, number>,
  types: readonly GlAccountType[],
  title: string,
  sectionTotalLabel: string,
  extra: { label: string; amountTh: number }[] = []
): { lines: StatementLine[]; totalTh: number } {
  const inSection = (a: ChartAccount) => types.includes(a.account_type);
  const byId = new Map(chart.map((a) => [a.id, a]));
  const kids = new Map<number, ChartAccount[]>();
  const roots: ChartAccount[] = [];
  const sorted = [...chart].filter(inSection).sort((a, b) => a.code.localeCompare(b.code));
  for (const a of sorted) {
    const parent = a.parent_id === null ? undefined : byId.get(a.parent_id);
    // An account whose group is missing or of another type still shows, at
    // the top of its section, so the totals never lose it.
    if (parent && parent.is_group && inSection(parent)) kids.set(parent.id, [...(kids.get(parent.id) ?? []), a]);
    else roots.push(a);
  }

  const totals = new Map<number, number>();
  const totalOf = (a: ChartAccount): number => {
    if (!a.is_group) return amounts.get(a.id) ?? 0;
    const cached = totals.get(a.id);
    if (cached !== undefined) return cached;
    const sum = (kids.get(a.id) ?? []).reduce((s, k) => s + totalOf(k), 0);
    totals.set(a.id, sum);
    return sum;
  };
  const shows = (a: ChartAccount): boolean =>
    a.is_group ? (kids.get(a.id) ?? []).some(shows) : (amounts.get(a.id) ?? 0) !== 0;

  const lines: StatementLine[] = [line("section", 0, title, null)];
  const emit = (a: ChartAccount, depth: number) => {
    if (!shows(a)) return;
    if (!a.is_group) {
      lines.push(line("account", depth, a.name, amounts.get(a.id) ?? 0, a));
      return;
    }
    lines.push(line("group", depth, a.name, null));
    for (const k of kids.get(a.id) ?? []) emit(k, depth + 1);
    lines.push(line("subtotal", depth, totalLabel(a.name), totalOf(a)));
  };
  const top = roots.length === 1 && roots[0].is_group ? kids.get(roots[0].id) ?? [] : roots;
  for (const a of top) emit(a, 1);

  let totalTh = roots.reduce((s, r) => s + totalOf(r), 0);
  for (const x of extra) {
    if (x.amountTh === 0) continue;
    lines.push(line("account", 1, x.label, x.amountTh));
    totalTh += x.amountTh;
  }
  lines.push(line("total", 0, sectionTotalLabel, totalTh));
  return { lines, totalTh };
}

// Whether a statement has anything to show beyond its headings and zero totals.
export function hasAccountLines(lines: readonly StatementLine[]): boolean {
  return lines.some((l) => l.kind === "account");
}

// ---- Profit and loss ----

export type ProfitAndLoss = {
  from: string;
  to: string;
  baseCurrency: string;
  // "Department: Sales" when filtered by a cost center, else null.
  costCenter: string | null;
  lines: StatementLine[];
  totalIncome: number;
  totalExpenses: number;
  netProfit: number;
};

// Income accounts (credit − debit) and expense accounts (debit − credit)
// moved between `from` and `to`, under their chart headings.
export function buildProfitAndLoss(input: {
  chart: readonly ChartAccount[];
  totals: readonly AccountTotals[];
  from: string;
  to: string;
  baseCurrency: string;
  costCenter?: string | null;
}): ProfitAndLoss {
  const amounts = normalAmounts(input.chart, input.totals);
  const income = buildSection(input.chart, amounts, ["income"], "Income", "Total income");
  const expenses = buildSection(input.chart, amounts, ["expense"], "Expenses", "Total expenses");
  const netTh = income.totalTh - expenses.totalTh;
  return {
    from: input.from,
    to: input.to,
    baseCurrency: input.baseCurrency,
    costCenter: input.costCenter ?? null,
    lines: [...income.lines, ...expenses.lines, line("result", 0, "Net profit", netTh)],
    totalIncome: income.totalTh / 1000,
    totalExpenses: expenses.totalTh / 1000,
    netProfit: netTh / 1000,
  };
}

// ---- Balance sheet ----

export type BalanceSheet = {
  asOf: string;
  baseCurrency: string;
  lines: StatementLine[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  earningsPriorYears: number;
  earningsThisYear: number;
  // Assets = liabilities + equity; `difference` is assets minus the other two.
  balanced: boolean;
  difference: number;
};

// Profit (income less expenses) in a set of account totals.
function earningsTh(chart: readonly ChartAccount[], totals: readonly AccountTotals[]): number {
  const type = new Map(chart.map((a) => [a.id, a.account_type]));
  let sum = 0;
  for (const t of totals) {
    const accountType = type.get(t.account_id);
    if (accountType === "income" || accountType === "expense") sum += th(t.credit) - th(t.debit);
  }
  return sum;
}

// Balances at the end of `asOf`: assets (debit − credit), liabilities and
// equity (credit − debit). There's no year-end close yet, so equity also
// carries the profit worked out from the income and expense accounts:
// before 1 January of the as-at year, and since then. `totals` covers every
// entry up to `asOf`; `thisYear` the ones from 1 January of its year.
export function buildBalanceSheet(input: {
  chart: readonly ChartAccount[];
  totals: readonly AccountTotals[];
  thisYear: readonly AccountTotals[];
  asOf: string;
  baseCurrency: string;
}): BalanceSheet {
  const amounts = normalAmounts(input.chart, input.totals);
  const thisYearTh = earningsTh(input.chart, input.thisYear);
  const priorTh = earningsTh(input.chart, input.totals) - thisYearTh;
  const assets = buildSection(input.chart, amounts, ["asset"], "Assets", "Total assets");
  const liabilities = buildSection(input.chart, amounts, ["liability"], "Liabilities", "Total liabilities");
  const equity = buildSection(input.chart, amounts, ["equity"], "Equity", "Total equity", [
    { label: "Earnings from prior years", amountTh: priorTh },
    { label: "Earnings this year", amountTh: thisYearTh },
  ]);
  const otherSideTh = liabilities.totalTh + equity.totalTh;
  const differenceTh = assets.totalTh - otherSideTh;
  return {
    asOf: input.asOf,
    baseCurrency: input.baseCurrency,
    lines: [...assets.lines, ...liabilities.lines, ...equity.lines, line("result", 0, "Total liabilities and equity", otherSideTh)],
    totalAssets: assets.totalTh / 1000,
    totalLiabilities: liabilities.totalTh / 1000,
    totalEquity: equity.totalTh / 1000,
    earningsPriorYears: priorTh / 1000,
    earningsThisYear: thisYearTh / 1000,
    balanced: differenceTh === 0,
    difference: differenceTh / 1000,
  };
}

// ---- General ledger by account ----

// One journal line on the account, as read from the database.
export type LedgerLineInput = {
  entry_id: number;
  entry_date: string; // "YYYY-MM-DD"
  entry_description: string;
  line_description: string;
  source_type: string;
  source_id: number | null;
  debit: string | number; // base currency
  credit: string | number;
};

export type GeneralLedgerRow =
  | {
      kind: "line";
      date: string;
      entryId: number;
      entryNumber: string;
      description: string;
      source: string;
      debit: number;
      credit: number;
      balance: number;
    }
  // An income or expense account starts each financial year at zero.
  | { kind: "year"; date: string; description: string; balance: number };

export type GeneralLedger = {
  account: { id: number; code: string; name: string; account_type: GlAccountType };
  from: string;
  to: string;
  baseCurrency: string;
  normalSide: "debit" | "credit";
  opening: number;
  rows: GeneralLedgerRow[];
  totalDebit: number;
  totalCredit: number;
  closing: number;
};

// Income and expense accounts count from 1 January each year: earlier
// years are closed into equity (the balance sheet's earnings rows).
export function resetsEachYear(type: GlAccountType): boolean {
  return type === "income" || type === "expense";
}

// One account between `from` and `to`: the opening balance, each line in
// date order with a running balance on the account's normal side, then the
// closing balance. `opening` is the debits and credits before `from` (from 1
// January of its year for an income or expense account).
export function buildGeneralLedger(input: {
  account: ChartAccount;
  from: string;
  to: string;
  baseCurrency: string;
  opening: { debit: string | number; credit: string | number };
  lines: readonly LedgerLineInput[];
}): GeneralLedger {
  const { account } = input;
  const side = normalSide(account.account_type);
  const signed = (d: number, c: number) => (side === "debit" ? d - c : c - d);
  const yearly = resetsEachYear(account.account_type);
  const yearRow = (year: string): GeneralLedgerRow => ({
    kind: "year",
    date: `${year}-01-01`,
    description: `Start of ${year}: the balance starts again at zero (earlier years count in equity)`,
    balance: 0,
  });

  const openingTh = signed(th(input.opening.debit), th(input.opening.credit));
  let balance = openingTh;
  let year = input.from.slice(0, 4);
  let debitTh = 0;
  let creditTh = 0;
  const rows: GeneralLedgerRow[] = [];
  for (const l of input.lines) {
    const lineYear = l.entry_date.slice(0, 4);
    if (yearly && lineYear !== year) {
      balance = 0;
      rows.push(yearRow(lineYear));
    }
    year = lineYear;
    const d = th(l.debit);
    const c = th(l.credit);
    debitTh += d;
    creditTh += c;
    balance += signed(d, c);
    rows.push({
      kind: "line",
      date: l.entry_date,
      entryId: l.entry_id,
      entryNumber: entryNumber(l.entry_id),
      description: l.line_description.trim() || l.entry_description,
      source: sourceRef(l.source_type, l.source_id),
      debit: d / 1000,
      credit: c / 1000,
      balance: balance / 1000,
    });
  }
  // A range that ends in a later year than its last line still starts that
  // year at zero.
  const endYear = input.to.slice(0, 4);
  if (yearly && endYear !== year) {
    balance = 0;
    rows.push(yearRow(endYear));
  }

  return {
    account: { id: account.id, code: account.code, name: account.name, account_type: account.account_type },
    from: input.from,
    to: input.to,
    baseCurrency: input.baseCurrency,
    normalSide: side,
    opening: openingTh / 1000,
    rows,
    totalDebit: debitTh / 1000,
    totalCredit: creditTh / 1000,
    closing: balance / 1000,
  };
}
