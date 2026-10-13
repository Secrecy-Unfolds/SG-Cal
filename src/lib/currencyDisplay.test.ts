import { describe, expect, it } from "vitest";
import { convertToBaseForDate, resolveHistoricalRate, sumBlendedByDate, type ExchangeRateSnapshot } from "./currencyDisplay";

const snapshot: ExchangeRateSnapshot = {
  current: { EUR: 0.42, GBP: 0.36 },
  history: [
    { currency: "EUR", effectiveMonth: "2026-01-01", rate: 0.4 },
    { currency: "EUR", effectiveMonth: "2026-03-01", rate: 0.41 },
    { currency: "GBP", effectiveMonth: "2026-02-01", rate: 0.35 },
  ],
};

describe("resolveHistoricalRate", () => {
  it("uses the latest history snapshot at or before the date's month", () => {
    expect(resolveHistoricalRate("EUR", "2026-03-15", snapshot)).toBe(0.41);
  });

  it("falls back to the last rate set before the date, for a month with no explicit edit", () => {
    expect(resolveHistoricalRate("EUR", "2026-02-10", snapshot)).toBe(0.4);
  });

  it("falls back to today's current rate when no historical snapshot exists yet", () => {
    expect(resolveHistoricalRate("GBP", "2026-01-15", snapshot)).toBe(0.36);
  });

  it("returns null for a currency with no history and no current rate", () => {
    expect(resolveHistoricalRate("JPY", "2026-03-15", snapshot)).toBeNull();
  });
});

describe("convertToBaseForDate", () => {
  it("returns the amount unchanged when already in the base currency", () => {
    expect(convertToBaseForDate(100, "OMR", "2026-03-15", "OMR", snapshot)).toBe(100);
  });

  it("converts using the rate in effect for the entry's own month", () => {
    expect(convertToBaseForDate(100, "EUR", "2026-03-15", "OMR", snapshot)).toBeCloseTo(41, 10);
  });

  it("returns null for a non-finite amount", () => {
    expect(convertToBaseForDate(NaN, "EUR", "2026-03-15", "OMR", snapshot)).toBeNull();
  });

  it("returns null for an unconfigured currency rather than guessing a 1:1 rate", () => {
    expect(convertToBaseForDate(100, "JPY", "2026-03-15", "OMR", snapshot)).toBeNull();
  });
});

describe("sumBlendedByDate", () => {
  it("sums items converted at each item's own historical rate", () => {
    const result = sumBlendedByDate(
      [
        { amount: 100, currency: "EUR", date: "2026-03-15" }, // 0.41 rate -> 41
        { amount: 100, currency: "GBP", date: "2026-02-15" }, // 0.35 rate -> 35
        { amount: 50, currency: "OMR", date: "2026-03-15" }, // base currency, unchanged
      ],
      "OMR",
      snapshot
    );
    expect(result.total).toBeCloseTo(126, 10);
    expect(result.excludedCurrencies).toEqual([]);
  });

  it("excludes unconfigured currencies from the total and reports them back", () => {
    const result = sumBlendedByDate(
      [
        { amount: 100, currency: "OMR", date: "2026-03-15" },
        { amount: 50, currency: "JPY", date: "2026-03-15" },
      ],
      "OMR",
      snapshot
    );
    expect(result.total).toBe(100);
    expect(result.excludedCurrencies).toEqual(["JPY"]);
  });

  it("returns a zero total with no excluded currencies for an empty list", () => {
    expect(sumBlendedByDate([], "OMR", snapshot)).toEqual({ total: 0, excludedCurrencies: [] });
  });
});
