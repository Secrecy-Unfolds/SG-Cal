import { describe, expect, it } from "vitest";
import { vatAmountFor } from "@/lib/accountingDisplay";

describe("vatAmountFor", () => {
  it("is the amount before VAT times the rate", () => {
    expect(vatAmountFor(100, 5, "OMR")).toBe(5);
    expect(vatAmountFor(150, 5, "USD")).toBe(7.5);
  });

  it("rounds to the baisa for the rial (0.5.57)", () => {
    expect(vatAmountFor(12.345, 5, "OMR")).toBe(0.617);
    expect(vatAmountFor(33.33, 5, "OMR")).toBe(1.667);
    expect(vatAmountFor(0.01, 5, "OMR")).toBe(0.001);
  });

  it("rounds to the cent for a 2-decimal currency", () => {
    expect(vatAmountFor(33.33, 5, "USD")).toBe(1.67);
    expect(vatAmountFor(20.1, 5, "USD")).toBe(1.01);
    expect(vatAmountFor(0.1, 5, "EUR")).toBe(0.01);
  });

  it("is 0 at a 0% rate, and for input that isn't a number", () => {
    expect(vatAmountFor(100, 0, "OMR")).toBe(0);
    expect(vatAmountFor(Number.NaN, 5, "OMR")).toBe(0);
    expect(vatAmountFor(100, Number.POSITIVE_INFINITY, "OMR")).toBe(0);
  });
});
