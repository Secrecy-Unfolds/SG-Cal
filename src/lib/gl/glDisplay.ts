// The general ledger's client-safe types, rules and formatting
// (docs/erp-v6-roadmap.md, "F4 build plan: the double-entry ledger", 0.5.43).
// No server-only imports: the General Ledger page's client components use
// these, and the server code (lib/gl/journal.ts) runs the same validation
// and rounding, so the form and the server can't disagree.

import { MONEY_DECIMALS, currencyDecimals } from "@/lib/moneyPrecision";

export type GlAccountType = "asset" | "liability" | "equity" | "income" | "expense";

export const GL_ACCOUNT_TYPES: readonly GlAccountType[] = ["asset", "liability", "equity", "income", "expense"];

export const GL_ACCOUNT_TYPE_LABELS: Record<GlAccountType, string> = {
  asset: "Assets",
  liability: "Liabilities",
  equity: "Equity",
  income: "Income",
  expense: "Expenses",
};

// The side an account normally carries its balance on.
export function normalSide(type: GlAccountType): "debit" | "credit" {
  return type === "asset" || type === "expense" ? "debit" : "credit";
}

// The accounts automatic postings (slice 2) look up by role. Every one is
// seeded by db/schema.sql's starter chart (lib/gl/starterChart.test.ts) and
// can't be made inactive or deleted while it has this role.
export const GL_SYSTEM_KEYS = [
  "bank_default",
  "cash_default",
  "receivables",
  "inventory",
  "vat_input",
  "accumulated_depreciation",
  "suspense",
  "payables",
  "grni",
  "vat_output",
  "salaries_payable",
  "investor_loans",
  "bank_loans",
  "share_capital",
  "owner_contributions",
  "retained_earnings",
  "distributions",
  "government_grants",
  "other_income",
  "salaries_expense",
  "bank_charges",
  "depreciation",
  "general_expense",
  // 0.5.49: a loan's payouts (interest).
  "interest_expense",
  // 0.5.50: purchases, expensed when bought.
  "materials_expense",
  // 0.5.92 (payroll): social insurance and staff advances.
  "social_insurance_payable",
  "social_insurance_expense",
  "staff_advances",
] as const;
export type GlSystemKey = (typeof GL_SYSTEM_KEYS)[number];

export type GlAccountRow = {
  id: number;
  code: string;
  name: string;
  account_type: GlAccountType;
  parent_id: number | null;
  is_group: boolean;
  system_key: string | null;
  is_active: boolean;
  description: string;
  // Whether any journal line uses it (then it can't be deleted).
  has_postings: boolean;
};

// What posted an entry. Slice 1 has manual entries and reversals; slice 2
// adds the automatic ones.
export const GL_SOURCE_LABELS: Record<string, string> = {
  manual: "Manual",
  reversal: "Reversal",
  transaction: "Ledger transaction",
  invoice: "Customer invoice",
  vendor_invoice: "Vendor invoice",
  vendor_payment: "Vendor payment",
  payroll_run: "Payroll",
  investment: "Investment",
  payout: "Payout",
  capital_entry: "Capital entry",
  government_support: "Government support",
  opening: "Opening balance",
  // 0.5.82: the year-end close (source_id is the year).
  year_end: "Year-end close",
  // 0.5.85–0.5.86 (A7): fixed assets.
  asset_opening: "Fixed assets opening",
  depreciation: "Depreciation",
};

export function sourceLabel(sourceType: string): string {
  return GL_SOURCE_LABELS[sourceType] ?? sourceType;
}

// What posted an entry, with the record's number when a record did
// ("Ledger transaction #12"). A reversal's source is the entry it reverses,
// which its own line already names.
export function sourceRef(sourceType: string, sourceId: number | null): string {
  const label = sourceLabel(sourceType);
  if (sourceType === "year_end" && sourceId !== null) return `${label} ${sourceId}`;
  return sourceType === "manual" || sourceType === "reversal" || sourceId === null ? label : `${label} #${sourceId}`;
}

export type GlEntryRow = {
  id: number;
  entry_date: string; // "YYYY-MM-DD"
  description: string;
  source_type: string;
  source_id: number | null;
  source_event: string;
  reverses_entry_id: number | null;
  // The entry that reversed this one, if any.
  reversed_by_entry_id: number | null;
  created_by_username: string;
  created_at: string;
  currency: string;
  total: string; // the entry's debits in its own currency
  total_base: string; // the same in the base currency
  line_count: number;
};

export type GlLineRow = {
  id: number;
  line_no: number;
  account_id: number;
  account_code: string;
  account_name: string;
  description: string;
  currency: string;
  debit: string;
  credit: string;
  rate_to_base: string;
  debit_base: string;
  credit_base: string;
  // The cost-center tags (A8), copied onto a reversal so the two cancel per
  // Department, Project and Team too.
  department_id: number | null;
  project_id: number | null;
  team_id: number | null;
};

export type GlEntryDetail = GlEntryRow & { lines: GlLineRow[] };

export type TrialBalanceRow = {
  account_id: number;
  code: string;
  name: string;
  account_type: GlAccountType;
  debit: number; // a debit balance, else 0
  credit: number; // a credit balance, else 0
};

export type TrialBalance = {
  asOf: string;
  baseCurrency: string;
  rows: TrialBalanceRow[];
  totalDebit: number;
  totalCredit: number;
};

// "JE-00042": the entry's number until F5 brings number series.
export function entryNumber(id: number): string {
  return `JE-${String(id).padStart(5, "0")}`;
}

// The base currency is the Omani rial: three decimals (baisa).
export function formatBase(amount: number | string, currency: string): string {
  const n = typeof amount === "string" ? parseFloat(amount) : amount;
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} ${currency}`;
}

// One line of an entry as entered: amounts in the entry's own currency.
export type GlLineInput = {
  accountId: number;
  description?: string;
  debit: number;
  credit: number;
};

// NUMERIC(15, 3): the largest amount a line can hold (0.5.57; before,
// NUMERIC(14, 2)).
export const GL_MAX_AMOUNT = 999_999_999_999.999;

// An amount in whole thousandths, or null when it's negative, too large, or
// has more decimals than the currency is written with ("10.005" USD is
// refused, not rounded; "12.345" OMR is fine).
function toThousandths(amount: number, currency: string | undefined): number | null {
  if (!Number.isFinite(amount) || amount < 0 || amount > GL_MAX_AMOUNT) return null;
  const decimals = currency === undefined ? MONEY_DECIMALS : currencyDecimals(currency);
  const scaled = amount * 10 ** decimals;
  if (Math.abs(Math.round(scaled) - scaled) >= 1e-6) return null;
  return Math.round(amount * 1000);
}

const decimalsRule = (decimals: number) =>
  decimals === 0 ? "whole numbers" : `numbers with at most ${decimals === 1 ? "one decimal" : `${decimals} decimals`}`;

// Why an entry's lines can't be posted, or null when they can. Every line is
// in the entry's one currency, so its debits and credits must match exactly
// before any conversion. With the currency, amounts may have as many
// decimals as it's written with (3 for the rial); without it, up to 3.
export function validateEntryLines(lines: readonly GlLineInput[], currency?: string): string | null {
  if (lines.length < 2) return "An entry needs at least two lines.";
  if (lines.length > 200) return "An entry can have at most 200 lines.";
  const decimals = currency === undefined ? MONEY_DECIMALS : currencyDecimals(currency);
  let debits = 0;
  let credits = 0;
  for (const [i, line] of lines.entries()) {
    const n = i + 1;
    if (!Number.isInteger(line.accountId) || line.accountId <= 0) return `Line ${n}: choose an account.`;
    const debit = toThousandths(line.debit, currency);
    const credit = toThousandths(line.credit, currency);
    if (debit === null || credit === null) {
      return `Line ${n}: amounts must be positive ${decimalsRule(decimals)}.`;
    }
    if ((debit > 0) === (credit > 0)) return `Line ${n}: enter either a debit or a credit.`;
    debits += debit;
    credits += credit;
  }
  if (debits !== credits) {
    const show = (th: number) => (th / 1000).toFixed(decimals);
    return `Debits (${show(debits)}) and credits (${show(credits)}) must be equal.`;
  }
  return null;
}

// Each line's base-currency amounts, in thousandths, at `rateToBase`.
// Rounding each line can leave the two sides a few thousandths apart; the
// difference goes onto the largest line of the smaller side, so the entry
// balances exactly in the base currency (the database checks it). Expects
// lines that passed validateEntryLines.
export function toBaseAmounts(
  lines: readonly GlLineInput[],
  rateToBase: number
): { debitBase: number; creditBase: number }[] {
  if (!Number.isFinite(rateToBase) || rateToBase <= 0) throw new Error("A positive exchange rate is needed");
  const thousandths = (amount: number) => (amount > 0 ? Math.round(Number((amount * rateToBase * 1000).toFixed(4))) : 0);
  const out = lines.map((l) => ({ d: thousandths(l.debit), c: thousandths(l.credit) }));
  const diff = out.reduce((s, x) => s + x.d, 0) - out.reduce((s, x) => s + x.c, 0);
  if (diff !== 0) {
    if (Math.abs(diff) > lines.length) throw new Error("Lines that balance can't differ by more than rounding");
    const side = diff > 0 ? "c" : "d";
    let target = -1;
    for (const [i, x] of out.entries()) if (x[side] > 0 && (target < 0 || x[side] > out[target][side])) target = i;
    out[target][side] += Math.abs(diff);
  }
  return out.map((x) => ({ debitBase: x.d / 1000, creditBase: x.c / 1000 }));
}

// The nearest group a four-digit code falls under (1110 -> 1100 -> 1000):
// the same rule db/schema.sql's seed uses to set each account's parent.
export function parentGroupCode(code: string, groupCodes: ReadonlySet<string>): string | null {
  const candidates = [`${code.slice(0, 3)}0`, `${code.slice(0, 2)}00`, `${code.slice(0, 1)}000`];
  return candidates.find((c) => c !== code && groupCodes.has(c)) ?? null;
}
