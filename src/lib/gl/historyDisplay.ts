// Client-safe shapes for converting history (0.5.47, lib/gl/history.ts):
// the General Ledger's "Convert history" tab reads these.

import { currencyDecimals } from "@/lib/moneyPrecision";

export type HistoryStatus = {
  // When automatic posting started; null before the schema ran.
  since: string | null;
  // When a Super Admin first ran the conversion; null until then.
  convertedAt: string | null;
  // Records from before automatic posting started, and how many of them
  // have been in the journal.
  records: number;
  inJournal: number;
};

// One free-text category of ledger rows saved without an account.
export type CategoryMappingRow = {
  kind: "income" | "expense";
  category_key: string; // trimmed, lower-cased
  category: string; // as typed ("" = no category)
  records: number; // approved or pending rows that fall to it
  in_journal: number; // of those, rows posted already (to Suspense, or its mapping)
  totals: { currency: string; amount: string }[];
  gl_account_id: number | null; // where it's mapped; null = Suspense
  // An account rows with the same category were given since, or one named
  // like it.
  suggested_gl_account_id: number | null;
};

export type HistoryPreview = {
  since: string | null;
  convertedAt: string | null;
  baseCurrency: string;
  bySource: {
    type: string;
    records: number; // from before automatic posting started
    inJournal: number; // already posted (an earlier run)
    toPost: number; // records that would post
    nothing: number; // drafts, pending, rejected, zero amounts
    entries: number; // journal entries they'd make
  }[];
  entries: number;
  byAccount: { accountId: number; code: string; name: string; accountType: string; currency: string; debit: string; credit: string }[];
  suspenseCount: number;
  suspense: { type: string; id: number; date: string; description: string; note: string; currency: string; amount: string }[];
  missingRates: { currency: string; month: string; entries: number }[];
  inClosedPeriods: number;
  problems: { type: string; id: number; error: string }[];
};

export type HistoryBatchResult = {
  processed: number;
  posted: number; // journal entries posted
  nothing: number; // records with nothing (new) to post
  waiting: number; // records that couldn't post: in "Waiting to post"
  errors: { type: string; id: number; error: string }[];
  next: string | null; // pass back for the next batch; null when done
  left: number;
};

// "1,250.000 OMR · 300.00 USD"
export function formatTotals(totals: { currency: string; amount: string }[], baseCurrency: string): string {
  if (totals.length === 0) return "—";
  return totals
    .map((t) => {
      const n = parseFloat(t.amount);
      const digits = t.currency === baseCurrency ? 3 : currencyDecimals(t.currency);
      const text = Number.isFinite(n)
        ? n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
        : t.amount;
      return `${text} ${t.currency}`;
    })
    .join(" · ");
}

// Whether an account suits a category: income never posts to an expense
// account, nor the other way round. Assets, liabilities and equity stay
// open (lib/gl/history.ts checks the same).
export function accountSuitsCategory(kind: "income" | "expense", accountType: string): boolean {
  return kind === "income" ? accountType !== "expense" : accountType !== "income";
}
