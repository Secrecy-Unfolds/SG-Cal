import { describe, expect, it } from "vitest";
import { billAvailableTh, itemAmountError, runTotalTh } from "@/lib/paymentRunsDisplay";

// 0.5.91 (A3 phase d): payment runs.
describe("payment runs", () => {
  it("leaves out what other open runs already hold", () => {
    expect(billAvailableTh(1_000_000, 0)).toBe(1_000_000);
    expect(billAvailableTh(1_000_000, 400_000)).toBe(600_000);
    expect(billAvailableTh(1_000_000, 1_200_000)).toBe(0);
  });
  it("adds up a run and checks an item", () => {
    expect(runTotalTh([{ amount: "12.345" }, { amount: 0.655 }])).toBe(13_000);
    expect(itemAmountError(0, null)).toBe("Enter a positive amount.");
    expect(itemAmountError(700_000, 600_000)).toBe("That's more than is left to pay on it (600.000).");
    expect(itemAmountError(600_000, 600_000)).toBeNull();
    expect(itemAmountError(5_000_000, null)).toBeNull();
  });
});
