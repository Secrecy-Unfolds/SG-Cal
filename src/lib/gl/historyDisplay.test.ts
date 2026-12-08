import { describe, expect, it } from "vitest";
import { accountSuitsCategory, formatTotals } from "@/lib/gl/historyDisplay";

// lib/gl/historyDisplay.ts (0.5.47): the Convert history tab's helpers.

describe("formatTotals", () => {
  it("shows each currency, the base currency to 3 decimals", () => {
    expect(
      formatTotals(
        [
          { currency: "OMR", amount: "1250.5" },
          { currency: "USD", amount: "300" },
        ],
        "OMR"
      )
    ).toBe("1,250.500 OMR · 300.00 USD");
  });

  it("shows a dash when there's nothing", () => {
    expect(formatTotals([], "OMR")).toBe("—");
  });
});

describe("accountSuitsCategory", () => {
  it("never sends income to an expense account, nor an expense to an income account", () => {
    expect(accountSuitsCategory("income", "expense")).toBe(false);
    expect(accountSuitsCategory("expense", "income")).toBe(false);
  });

  it("allows the matching type, and assets, liabilities and equity for either", () => {
    expect(accountSuitsCategory("income", "income")).toBe(true);
    expect(accountSuitsCategory("expense", "expense")).toBe(true);
    for (const t of ["asset", "liability", "equity"]) {
      expect(accountSuitsCategory("income", t)).toBe(true);
      expect(accountSuitsCategory("expense", t)).toBe(true);
    }
  });
});
