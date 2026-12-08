// The year-end close (0.5.82, docs/erp-v6-roadmap.md "Year-end close to
// retained earnings"): one entry dated 31 December brings every income and
// expense account to zero, the difference (the year's profit or loss) into
// Retained earnings. Client-safe and pure, so the preview on the page and
// the entry the server posts are the same lines.

// An income or expense account's base-currency balance as at 31 December,
// debit − credit, in thousandths (income normally negative, expenses
// positive).
export type YearEndBalance = { accountId: number; code: string; name: string; balanceTh: number };

export type YearEndLine = { accountId: number; description: string; debit: number; credit: number };

export function yearEndLines(
  balances: YearEndBalance[],
  retainedEarningsId: number,
  year: number
): { lines: YearEndLine[]; profit: number } {
  const description = `Year-end close ${year}`;
  const lines: YearEndLine[] = [];
  let profitTh = 0;
  for (const b of balances) {
    if (b.balanceTh === 0) continue;
    profitTh -= b.balanceTh;
    lines.push(
      b.balanceTh > 0
        ? { accountId: b.accountId, description, debit: 0, credit: b.balanceTh / 1000 }
        : { accountId: b.accountId, description, debit: -b.balanceTh / 1000, credit: 0 }
    );
  }
  if (profitTh > 0) lines.push({ accountId: retainedEarningsId, description: `${description}: profit`, debit: 0, credit: profitTh / 1000 });
  if (profitTh < 0) lines.push({ accountId: retainedEarningsId, description: `${description}: loss`, debit: -profitTh / 1000, credit: 0 });
  return { lines, profit: profitTh / 1000 };
}

// Entries the year-end close posts, and their reversals when a year is
// reopened, carry this source type.
export const YEAR_END_SOURCE = "year_end";
