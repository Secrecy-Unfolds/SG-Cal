import { describe, expect, it } from "vitest";
import { yearEndLines } from "@/lib/gl/yearEndDisplay";

// 0.5.82: the year-end close's lines.
describe("yearEndLines", () => {
  const RE = 99;

  it("zeroes income and expenses and puts the profit into Retained earnings", () => {
    const { lines, profit } = yearEndLines(
      [
        { accountId: 1, code: "4100", name: "Sales", balanceTh: -1_000_500 },
        { accountId: 2, code: "6100", name: "Rent", balanceTh: 400_000 },
        { accountId: 3, code: "6810", name: "Bank charges", balanceTh: 0 },
        { accountId: 4, code: "4900", name: "Refunds given", balanceTh: 12_345 },
      ],
      RE,
      2026
    );
    expect(profit).toBe(588.155);
    expect(lines).toEqual([
      { accountId: 1, description: "Year-end close 2026", debit: 1000.5, credit: 0 },
      { accountId: 2, description: "Year-end close 2026", debit: 0, credit: 400 },
      { accountId: 4, description: "Year-end close 2026", debit: 0, credit: 12.345 },
      { accountId: RE, description: "Year-end close 2026: profit", debit: 0, credit: 588.155 },
    ]);
    const th = (n: number) => Math.round(n * 1000);
    expect(lines.reduce((s, l) => s + th(l.debit) - th(l.credit), 0)).toBe(0);
  });

  it("debits a loss, and posts nothing for a year with no income or expenses", () => {
    const loss = yearEndLines(
      [
        { accountId: 1, code: "4100", name: "Sales", balanceTh: -100_000 },
        { accountId: 2, code: "6100", name: "Rent", balanceTh: 300_000 },
      ],
      RE,
      2026
    );
    expect(loss.profit).toBe(-200);
    expect(loss.lines[2]).toEqual({ accountId: RE, description: "Year-end close 2026: loss", debit: 200, credit: 0 });
    expect(yearEndLines([{ accountId: 1, code: "4100", name: "Sales", balanceTh: 0 }], RE, 2026)).toEqual({ lines: [], profit: 0 });
  });
});
