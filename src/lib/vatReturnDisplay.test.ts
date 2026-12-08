import { describe, expect, it } from "vitest";
import {
  buildVatReturn,
  parseQuarterKey,
  quarterKey,
  quarterLabel,
  quarterOf,
  quarterRange,
  recentQuarters,
  type VatDocument,
} from "@/lib/vatReturnDisplay";

// 0.5.76 (A6 part 5): the quarterly VAT return.
describe("quarters", () => {
  it("knows each quarter's months and days", () => {
    expect(quarterOf("2026-12-05")).toEqual({ year: 2026, q: 4 });
    expect(quarterOf("2027-01-01")).toEqual({ year: 2027, q: 1 });
    expect(quarterRange({ year: 2026, q: 4 })).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(quarterRange({ year: 2028, q: 1 })).toEqual({ from: "2028-01-01", to: "2028-03-31" });
    expect(quarterRange({ year: 2026, q: 2 })).toEqual({ from: "2026-04-01", to: "2026-06-30" });
    expect(quarterLabel({ year: 2026, q: 4 })).toBe("Q4 2026 (Oct–Dec)");
  });

  it("reads and writes a quarter's key", () => {
    expect(parseQuarterKey("2026-Q3")).toEqual({ year: 2026, q: 3 });
    expect(parseQuarterKey("2026-Q5")).toBeNull();
    expect(parseQuarterKey(null)).toBeNull();
    expect(quarterKey({ year: 2026, q: 1 })).toBe("2026-Q1");
  });

  it("lists the current quarter, then the ones before it, across a year", () => {
    expect(recentQuarters("2026-02-10", 3).map(quarterKey)).toEqual(["2026-Q1", "2025-Q4", "2025-Q3"]);
  });
});

describe("buildVatReturn", () => {
  const doc = (over: Partial<VatDocument>): VatDocument => ({
    kind: "sale",
    vatType: "standard",
    source: "Invoice INV-1",
    party: "ZZ Port",
    date: "2026-11-10",
    currency: "OMR",
    value: 100,
    vat: 5,
    baseValue: 100,
    baseVat: 5,
    ...over,
  });

  it("adds up sales and purchases by VAT type, and nets the books' VAT", () => {
    const r = buildVatReturn({
      quarter: { year: 2026, q: 4 },
      baseCurrency: "OMR",
      documents: [
        doc({}),
        doc({ source: "Invoice INV-2", value: 12.345, vat: 0.617, baseValue: 12.345, baseVat: 0.617 }),
        doc({ vatType: "zero_rated", value: 40, vat: 0, baseValue: 40, baseVat: 0 }),
        doc({ vatType: "exempt", value: 30, vat: 0, baseValue: 30, baseVat: 0 }),
        doc({ kind: "purchase", source: "Vendor invoice V-1", value: 60, vat: 3, baseValue: 60, baseVat: 3 }),
        doc({ kind: "purchase", vatType: "exempt", value: 10, vat: 0, baseValue: 10, baseVat: 0 }),
      ],
      books: { outputVat: 5.617, inputVat: 3 },
    });
    expect(r.label).toBe("Q4 2026 (Oct–Dec)");
    expect(r.sales.standard).toEqual({ value: 112.345, vat: 5.617 });
    expect(r.sales.zeroRated).toEqual({ value: 40, vat: 0 });
    expect(r.sales.exempt).toEqual({ value: 30, vat: 0 });
    expect(r.sales.total).toEqual({ value: 182.345, vat: 5.617 });
    expect(r.purchases.standard).toEqual({ value: 60, vat: 3 });
    expect(r.purchases.other).toEqual({ value: 10, vat: 0 });
    expect(r.net).toBe(2.617);
    expect(r.differences).toEqual({ output: 0, input: 0 });
  });

  it("says where the books and the documents differ, and leaves out what has no exchange rate", () => {
    const r = buildVatReturn({
      quarter: { year: 2026, q: 4 },
      baseCurrency: "OMR",
      documents: [doc({}), doc({ source: "Invoice INV-9", currency: "EUR", baseValue: null, baseVat: null })],
      books: { outputVat: 7, inputVat: 10 },
    });
    expect(r.sales.standard).toEqual({ value: 100, vat: 5 });
    expect(r.differences).toEqual({ output: 2, input: 10 });
    expect(r.net).toBe(-3);
    expect(r.unconverted.map((d) => d.source)).toEqual(["Invoice INV-9"]);
  });
});
