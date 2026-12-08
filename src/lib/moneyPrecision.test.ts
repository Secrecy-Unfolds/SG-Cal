import { describe, expect, it } from "vitest";
import {
  currencyDecimals,
  formatAmount,
  hasAllowedDecimals,
  moneyDecimalsError,
  moneyStep,
  roundMoney,
  thousandths,
} from "@/lib/moneyPrecision";
import { formatMoney } from "@/lib/procurementDisplay";

describe("currencyDecimals", () => {
  it("is 3 for the rial and the dinars, 0 for the yen, 2 otherwise", () => {
    expect(currencyDecimals("OMR")).toBe(3);
    expect(currencyDecimals("kwd")).toBe(3);
    expect(currencyDecimals(" BHD ")).toBe(3);
    expect(currencyDecimals("JPY")).toBe(0);
    expect(currencyDecimals("USD")).toBe(2);
    expect(currencyDecimals("AED")).toBe(2);
  });

  it("gives an unknown or missing code 2", () => {
    expect(currencyDecimals("ZZZ")).toBe(2);
    expect(currencyDecimals("")).toBe(2);
    expect(currencyDecimals(null)).toBe(2);
  });
});

describe("thousandths", () => {
  it("keeps the baisa", () => {
    expect(thousandths("12.345")).toBe(12345);
    expect(thousandths(0.1)).toBe(100);
    expect(thousandths("-5.5")).toBe(-5500);
  });

  it("is 0 for anything that isn't a number", () => {
    expect(thousandths(null)).toBe(0);
    expect(thousandths(undefined)).toBe(0);
    expect(thousandths("abc")).toBe(0);
  });
});

describe("roundMoney", () => {
  it("rounds to the currency's decimals, halves away from zero", () => {
    expect(roundMoney(1.6665, "OMR")).toBe(1.667);
    expect(roundMoney(1.0005, "OMR")).toBe(1.001);
    expect(roundMoney(10.005, "USD")).toBe(10.01);
    expect(roundMoney(1.005, "USD")).toBe(1.01);
    expect(roundMoney(-1.005, "USD")).toBe(-1.01);
    expect(roundMoney(1234.5, "JPY")).toBe(1235);
  });

  it("leaves an amount that already fits alone", () => {
    expect(roundMoney(12.345, "OMR")).toBe(12.345);
    expect(roundMoney(0, "OMR")).toBe(0);
    expect(Object.is(roundMoney(-0.0001, "OMR"), 0)).toBe(true);
  });

  it("is 0 for a value that isn't finite", () => {
    expect(roundMoney(Number.NaN, "OMR")).toBe(0);
  });
});

describe("hasAllowedDecimals", () => {
  it("allows the baisa for the rial but not a third decimal for the dollar", () => {
    expect(hasAllowedDecimals(12.345, "OMR")).toBe(true);
    expect(hasAllowedDecimals(12.3456, "OMR")).toBe(false);
    expect(hasAllowedDecimals(10.05, "USD")).toBe(true);
    expect(hasAllowedDecimals(10.005, "USD")).toBe(false);
    expect(hasAllowedDecimals(100, "JPY")).toBe(true);
    expect(hasAllowedDecimals(100.5, "JPY")).toBe(false);
  });
});

describe("formatAmount and formatMoney (0.5.59)", () => {
  it("show each currency with its own decimals", () => {
    expect(formatAmount(12.345, "OMR")).toBe("12.345");
    expect(formatAmount("12.3", "OMR")).toBe("12.300");
    expect(formatAmount(12.345, "USD")).toBe("12.35");
    expect(formatAmount(1234.5, "JPY")).toBe("1235");
    expect(formatAmount("abc", "OMR")).toBe("—");
    expect(formatMoney("1300", "OMR")).toBe("1,300.000 OMR");
    expect(formatMoney(50, "USD")).toBe("50.00 USD");
    expect(formatMoney(null, "OMR")).toBe("—");
  });
});

describe("moneyStep (0.5.60)", () => {
  it("lets an input take the currency's decimals", () => {
    expect(moneyStep("OMR")).toBe("0.001");
    expect(moneyStep("USD")).toBe("0.01");
    expect(moneyStep("JPY")).toBe("1");
    expect(moneyStep(undefined)).toBe("0.01");
  });
});

describe("moneyDecimalsError (0.5.60)", () => {
  it("allows the baisa, refuses a third decimal in dollars, and names the field", () => {
    expect(moneyDecimalsError("OMR", { Amount: 12.345 })).toBeNull();
    expect(moneyDecimalsError("USD", { Amount: 10.05 })).toBeNull();
    expect(moneyDecimalsError("USD", { Amount: 10.005 })).toBe("Amount can have at most 2 decimals in USD.");
    expect(moneyDecimalsError("omr", { "Unit price": 1.2345 })).toBe("Unit price can have at most 3 decimals in OMR.");
    expect(moneyDecimalsError("JPY", { Salary: 100.5 })).toBe("Salary must be a whole number in JPY.");
  });

  it("skips fields left empty, and reports the first bad one", () => {
    expect(moneyDecimalsError("USD", { "Purchase cost": null, "Current value": undefined })).toBeNull();
    expect(moneyDecimalsError("USD", { "Unit price": 5, "Shipping cost": 1.001, "Customs cost": 2.002 })).toBe(
      "Shipping cost can have at most 2 decimals in USD."
    );
  });
});

// 0.5.69 (A4 part 1): what's paid towards a customer invoice and what's due.
describe("invoiceBalance", () => {
  it("counts payments, to the currency's decimals", async () => {
    const { invoiceBalance } = await import("@/lib/invoicesDisplay");
    expect(invoiceBalance({ status: "sent", total: "100.000", received: "40.250", currency: "OMR" })).toEqual({ paid: 40.25, due: 59.75 });
    expect(invoiceBalance({ status: "sent", total: "100.000", received: "0", currency: "OMR" })).toEqual({ paid: 0, due: 100 });
    expect(invoiceBalance({ status: "paid", total: "100.000", received: "100.000", currency: "OMR" })).toEqual({ paid: 100, due: 0 });
  });

  it("counts an invoice paid the old way (no payments) as paid in full", async () => {
    const { invoiceBalance } = await import("@/lib/invoicesDisplay");
    expect(invoiceBalance({ status: "paid", total: "1200.00", received: "0", currency: "OMR" })).toEqual({ paid: 1200, due: 0 });
  });
});

// 0.5.72 (A6 part 1): an invoice line's VAT, and an invoice's totals.
describe("lineAmounts and invoiceTotals", () => {
  it("works out each line's VAT on its amount, to the currency's decimals", async () => {
    const { lineAmounts } = await import("@/lib/invoicesDisplay");
    expect(lineAmounts(3, 12.345, 5, "OMR")).toEqual({ net: 37.035, vat: 1.852 });
    expect(lineAmounts(2, 100, 0, "OMR")).toEqual({ net: 200, vat: 0 });
    expect(lineAmounts(1, 10.01, 5, "USD")).toEqual({ net: 10.01, vat: 0.5 });
  });

  it("adds up the subtotal, VAT and total due", async () => {
    const { invoiceTotals } = await import("@/lib/invoicesDisplay");
    expect(
      invoiceTotals(
        [
          { quantity: 3, unitPrice: 12.345, vatRate: 5 },
          { quantity: 1, unitPrice: 50, vatRate: 0 },
        ],
        "OMR"
      )
    ).toEqual({ subtotal: 87.035, vat: 1.852, total: 88.887 });
  });
});

// 0.5.73 (A6 part 2): an invoice line's VAT type sets its rate.
describe("VAT types", () => {
  it("charges only a standard line, at Oman's standard rate", async () => {
    const { VAT_TYPES, isVatType, vatRateFor } = await import("@/lib/invoicesDisplay");
    expect(VAT_TYPES.map((t) => vatRateFor(t))).toEqual([5, 0, 0, 0]);
    expect(isVatType("zero_rated")).toBe(true);
    expect(isVatType("reduced")).toBe(false);
    expect(isVatType(5)).toBe(false);
  });
});
