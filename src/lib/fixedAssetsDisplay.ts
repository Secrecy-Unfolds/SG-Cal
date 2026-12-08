// Fixed assets in the books (0.5.84, A7: depreciation). Client-safe and
// pure: which ledger accounts an asset's cost can sit in, and the
// straight-line schedule the books post, the same rule the inventory list's
// live value uses (computeDepreciatedValue in lib/inventoryDisplay.ts), so
// the two always agree.

// An equipment account: an active, postable asset account under Property,
// plant and equipment (16xx) or Intangible assets (17xx), other than
// Accumulated depreciation.
export function isEquipmentAccount(a: { code: string; account_type: string; is_group: boolean; is_active: boolean; system_key: string | null }): boolean {
  return (
    a.account_type === "asset" &&
    !a.is_group &&
    a.is_active &&
    (a.code.startsWith("16") || a.code.startsWith("17")) &&
    a.system_key !== "accumulated_depreciation"
  );
}

// Whole months from the purchase date to `asOf` (both "YYYY-MM-DD"), a month
// counting once its day of the month is reached; never negative.
export function monthsElapsed(purchaseDate: string, asOf: string): number {
  const [py, pm, pd] = purchaseDate.split("-").map(Number);
  const [ay, am, ad] = asOf.split("-").map(Number);
  return Math.max(0, (ay - py) * 12 + (am - pm) + (ad >= pd ? 0 : -1));
}

// The depreciation to date on `asOf`, in thousandths: cost × months / life,
// capped at the cost, rounded once on the running total so the months add
// up to the cost exactly at the end of its life.
export function accumulatedDepreciationTh(costTh: number, purchaseDate: string, lifeMonths: number, asOf: string): number {
  if (costTh <= 0 || lifeMonths <= 0 || asOf < purchaseDate) return 0;
  const months = Math.min(monthsElapsed(purchaseDate, asOf), lifeMonths);
  return Math.round((costTh * months) / lifeMonths);
}

// The last day of the month `date` is in, and of the month before it.
export function monthEnd(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
export function previousMonthEnd(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
}

// An asset as the Fixed assets screen shows it (0.5.85, A7 part 2).
export type FixedAssetStatus = "in_books" | "not_in_books" | "no_account" | "incomplete";
export type FixedAssetRow = {
  id: number;
  name: string;
  currency: string;
  cost: number | null;
  purchaseDate: string | null;
  lifeMonths: number | null;
  accountId: number | null;
  accountLabel: string | null;
  purchaseOrderId: number | null;
  // Its purchase is posted to its equipment account in the ledger.
  purchaseInLedger: boolean;
  opening: { date: string; cost: number; depreciation: number } | null;
  // Depreciation the books hold for it (the opening's and each month's).
  depreciationInBooks: number;
  // What the schedule says to date.
  depreciationToDate: number;
  status: FixedAssetStatus;
};

export function fixedAssetStatus(a: {
  accountId: number | null;
  cost: number | null;
  purchaseDate: string | null;
  lifeMonths: number | null;
  purchaseInLedger: boolean;
  hasOpening: boolean;
}): FixedAssetStatus {
  if (!a.accountId) return "no_account";
  if (!a.cost || a.cost <= 0 || !a.purchaseDate || !a.lifeMonths || a.lifeMonths <= 0) return "incomplete";
  return a.purchaseInLedger || a.hasOpening ? "in_books" : "not_in_books";
}

export const FIXED_ASSET_STATUS_LABELS: Record<FixedAssetStatus, string> = {
  in_books: "In the books",
  not_in_books: "Not in the books yet",
  no_account: "No equipment account",
  incomplete: "Cost, purchase date or life missing",
};

// An asset's opening lines, as at `date` (thousandths): with its cost when
// its purchase isn't in the ledger (equipment debit; the depreciation used
// up so far to Accumulated depreciation; the rest to Retained earnings),
// else only the depreciation used up (against Retained earnings).
export function openingLines(
  a: { accountId: number; costTh: number; purchaseDate: string; lifeMonths: number; purchaseInLedger: boolean },
  date: string,
  accounts: { accumulated: number; retained: number }
): { lines: { accountId: number; debitTh: number; creditTh: number }[]; costTh: number; depreciationTh: number } {
  const dep = accumulatedDepreciationTh(a.costTh, a.purchaseDate, a.lifeMonths, date);
  if (a.purchaseInLedger) {
    return {
      lines: dep > 0 ? [{ accountId: accounts.retained, debitTh: dep, creditTh: 0 }, { accountId: accounts.accumulated, debitTh: 0, creditTh: dep }] : [],
      costTh: 0,
      depreciationTh: dep,
    };
  }
  return {
    lines: [
      { accountId: a.accountId, debitTh: a.costTh, creditTh: 0 },
      ...(dep > 0 ? [{ accountId: accounts.accumulated, debitTh: 0, creditTh: dep }] : []),
      ...(a.costTh - dep > 0 ? [{ accountId: accounts.retained, debitTh: 0, creditTh: a.costTh - dep }] : []),
    ],
    costTh: a.costTh,
    depreciationTh: dep,
  };
}

// The month-ends after `since` (itself a month-end) up to the last one
// that has ended on `today` (0.5.86, A7 part 3): what the monthly job owes.
export function dueMonthEnds(since: string, today: string): string[] {
  const last = previousMonthEnd(today);
  const out: string[] = [];
  let [y, m] = since.split("-").map(Number);
  for (;;) {
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    const e = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (e > last) break;
    out.push(e);
  }
  return out;
}
