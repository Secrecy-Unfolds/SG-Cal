import { describe, expect, it } from "vitest";
import {
  entryNumber,
  formatBase,
  normalSide,
  parentGroupCode,
  toBaseAmounts,
  validateEntryLines,
  type GlLineInput,
} from "@/lib/gl/glDisplay";

// lib/gl/glDisplay.ts (0.5.43): the rules both the entry form and the server
// apply before anything reaches the database.

const line = (accountId: number, debit: number, credit: number): GlLineInput => ({ accountId, debit, credit });

describe("validateEntryLines", () => {
  it("accepts balanced lines", () => {
    expect(validateEntryLines([line(1, 100, 0), line(2, 0, 60), line(3, 0, 40)])).toBeNull();
    expect(validateEntryLines([line(1, 0.1, 0), line(2, 0, 0.1)])).toBeNull();
  });

  it("needs at least two lines", () => {
    expect(validateEntryLines([line(1, 10, 0)])).toMatch(/at least two lines/);
    expect(validateEntryLines([])).toMatch(/at least two lines/);
  });

  it("refuses lines that don't balance exactly, shown in the currency's decimals", () => {
    expect(validateEntryLines([line(1, 10, 0), line(2, 0, 9.99)], "USD")).toBe("Debits (10.00) and credits (9.99) must be equal.");
    expect(validateEntryLines([line(1, 10, 0), line(2, 0, 9.999)], "OMR")).toBe("Debits (10.000) and credits (9.999) must be equal.");
    expect(validateEntryLines([line(1, 10, 0), line(2, 0, 9.99)])).toBe("Debits (10.000) and credits (9.990) must be equal.");
  });

  it("refuses a line with both sides, neither side, or no account", () => {
    expect(validateEntryLines([line(1, 5, 5), line(2, 0, 0)])).toMatch(/Line 1: enter either a debit or a credit/);
    expect(validateEntryLines([line(1, 5, 0), line(2, 0, 0)])).toMatch(/Line 2: enter either a debit or a credit/);
    expect(validateEntryLines([line(0, 5, 0), line(2, 0, 5)])).toMatch(/Line 1: choose an account/);
  });

  it("refuses negative amounts and more decimals than the currency has (0.5.57)", () => {
    expect(validateEntryLines([line(1, -5, 0), line(2, 0, -5)])).toMatch(/positive numbers/);
    expect(validateEntryLines([line(1, Number.NaN, 0), line(2, 0, 1)])).toMatch(/positive numbers/);
    // The rial has baisa: 3 decimals are fine, a 4th isn't.
    expect(validateEntryLines([line(1, 10.005, 0), line(2, 0, 10.005)], "OMR")).toBeNull();
    expect(validateEntryLines([line(1, 10.0005, 0), line(2, 0, 10.0005)], "OMR")).toMatch(/at most 3 decimals/);
    // The dollar has cents.
    expect(validateEntryLines([line(1, 10.005, 0), line(2, 0, 10.005)], "USD")).toMatch(/at most 2 decimals/);
    expect(validateEntryLines([line(1, 10.5, 0), line(2, 0, 10.5)], "JPY")).toMatch(/positive whole numbers/);
    // With no currency (automatic postings), up to 3, what a line holds.
    expect(validateEntryLines([line(1, 10.005, 0), line(2, 0, 10.005)])).toBeNull();
    expect(validateEntryLines([line(1, 10.0005, 0), line(2, 0, 10.0005)])).toMatch(/at most 3 decimals/);
  });
});

describe("toBaseAmounts", () => {
  const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 1000);

  it("keeps base-currency amounts as they are", () => {
    expect(toBaseAmounts([line(1, 150, 0), line(2, 0, 150)], 1)).toEqual([
      { debitBase: 150, creditBase: 0 },
      { debitBase: 0, creditBase: 150 },
    ]);
  });

  it("converts at the rate, to three decimals", () => {
    expect(toBaseAmounts([line(1, 100, 0), line(2, 0, 100)], 0.3845)).toEqual([
      { debitBase: 38.45, creditBase: 0 },
      { debitBase: 0, creditBase: 38.45 },
    ]);
  });

  it("puts a rounding difference on the largest line of the smaller side, so the entry balances", () => {
    // At 0.385, 0.05 is 0.01925 (rounds to 0.019) and 0.10 is 0.0385 (rounds
    // to 0.039): the debits come to 0.038 against 0.039, so the first debit
    // line takes the extra thousandth.
    expect(toBaseAmounts([line(1, 0.05, 0), line(2, 0.05, 0), line(3, 0, 0.1)], 0.385)).toEqual([
      { debitBase: 0.02, creditBase: 0 },
      { debitBase: 0.019, creditBase: 0 },
      { debitBase: 0, creditBase: 0.039 },
    ]);
  });

  it("balances across many awkward lines and rates", () => {
    for (const rate of [0.3845, 0.385, 0.0025, 1.2345678, 0.104]) {
      const lines = [line(1, 33.33, 0), line(2, 33.33, 0), line(3, 33.34, 0), line(4, 0, 50.01), line(5, 0, 49.99)];
      const out = toBaseAmounts(lines, rate);
      expect(sum(out.map((x) => x.debitBase)), String(rate)).toBe(sum(out.map((x) => x.creditBase)));
    }
  });

  it("refuses a rate that isn't positive", () => {
    expect(() => toBaseAmounts([line(1, 1, 0), line(2, 0, 1)], 0)).toThrow();
  });
});

describe("helpers", () => {
  it("numbers entries JE-00042", () => {
    expect(entryNumber(42)).toBe("JE-00042");
    expect(entryNumber(123456)).toBe("JE-123456");
  });

  it("formats base amounts to three decimals", () => {
    expect(formatBase(38.45, "OMR")).toBe("38.450 OMR");
    expect(formatBase("1234.5", "OMR")).toBe("1,234.500 OMR");
    expect(formatBase("x", "OMR")).toBe("—");
  });

  it("knows each type's normal side", () => {
    expect(normalSide("asset")).toBe("debit");
    expect(normalSide("expense")).toBe("debit");
    expect(normalSide("liability")).toBe("credit");
    expect(normalSide("equity")).toBe("credit");
    expect(normalSide("income")).toBe("credit");
  });

  it("finds the nearest group a code falls under", () => {
    const groups = new Set(["1000", "1100", "4000", "4900", "6000"]);
    expect(parentGroupCode("1110", groups)).toBe("1100");
    expect(parentGroupCode("1100", groups)).toBe("1000");
    expect(parentGroupCode("1990", groups)).toBe("1000");
    expect(parentGroupCode("4910", groups)).toBe("4900");
    expect(parentGroupCode("6810", groups)).toBe("6000");
    expect(parentGroupCode("1000", groups)).toBeNull();
  });
});
