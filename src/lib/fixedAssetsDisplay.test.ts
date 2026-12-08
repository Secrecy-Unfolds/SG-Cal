import { describe, expect, it } from "vitest";
import { accumulatedDepreciationTh, isEquipmentAccount, monthEnd, monthsElapsed, previousMonthEnd } from "@/lib/fixedAssetsDisplay";
import { computeDepreciatedValue } from "@/lib/inventoryDisplay";

// 0.5.84 (A7): the schedule the books post.
describe("fixed assets", () => {
  it("knows an equipment account", () => {
    const a = { code: "1630", account_type: "asset", is_group: false, is_active: true, system_key: null };
    expect(isEquipmentAccount(a)).toBe(true);
    expect(isEquipmentAccount({ ...a, code: "1690", system_key: "accumulated_depreciation" })).toBe(false);
    expect(isEquipmentAccount({ ...a, code: "1110" })).toBe(false);
    expect(isEquipmentAccount({ ...a, is_group: true })).toBe(false);
    expect(isEquipmentAccount({ ...a, code: "1710" })).toBe(true);
  });

  it("counts whole months, a month once its day is reached", () => {
    expect(monthsElapsed("2026-01-15", "2026-02-14")).toBe(0);
    expect(monthsElapsed("2026-01-15", "2026-02-15")).toBe(1);
    expect(monthsElapsed("2026-01-31", "2026-02-28")).toBe(0);
    expect(monthsElapsed("2026-01-31", "2026-03-31")).toBe(2);
    expect(monthsElapsed("2026-03-01", "2026-01-01")).toBe(0);
  });

  it("depreciates in a straight line, adding up to the cost exactly", () => {
    // 1,000.000 over 36 months, bought 10 Jan 2026.
    const at = (d: string) => accumulatedDepreciationTh(1_000_000, "2026-01-10", 36, d);
    expect(at("2026-01-31")).toBe(0);
    expect(at("2026-02-28")).toBe(27_778);
    expect(at("2026-03-31")).toBe(55_556);
    expect(at("2028-12-31")).toBe(972_222); // 35 of 36 months
    expect(at("2029-01-31")).toBe(1_000_000);
    expect(at("2030-12-31")).toBe(1_000_000);
    // the same value as the inventory list's live one, on the same day
    const months = monthsElapsed("2026-01-10", "2026-03-31");
    expect(1000 - at("2026-03-31") / 1000).toBeCloseTo(1000 - (1000 / 36) * months, 2);
    void computeDepreciatedValue;
  });

  it("finds month ends", () => {
    expect(monthEnd("2026-02-10")).toBe("2026-02-28");
    expect(monthEnd("2028-02-01")).toBe("2028-02-29");
    expect(previousMonthEnd("2026-12-06")).toBe("2026-11-30");
    expect(previousMonthEnd("2027-01-01")).toBe("2026-12-31");
  });
});

// 0.5.85 (A7 part 2): the opening.
import { fixedAssetStatus, openingLines } from "@/lib/fixedAssetsDisplay";
describe("opening", () => {
  const accounts = { accumulated: 1690, retained: 3300 };
  const laptop = { accountId: 1630, costTh: 1_200_000, purchaseDate: "2026-01-01", lifeMonths: 24, purchaseInLedger: false };

  it("brings in the cost, the depreciation used up, and the rest against Retained earnings", () => {
    // 10 of 24 months used up on 30 Nov 2026 (bought 1 Jan): 500.000.
    expect(openingLines(laptop, "2026-11-30", accounts)).toEqual({
      lines: [
        { accountId: 1630, debitTh: 1_200_000, creditTh: 0 },
        { accountId: 1690, debitTh: 0, creditTh: 500_000 },
        { accountId: 3300, debitTh: 0, creditTh: 700_000 },
      ],
      costTh: 1_200_000,
      depreciationTh: 500_000,
    });
  });

  it("only the depreciation when the purchase is already in the ledger, and nothing for a new asset", () => {
    expect(openingLines({ ...laptop, purchaseInLedger: true }, "2026-11-30", accounts).lines).toEqual([
      { accountId: 3300, debitTh: 500_000, creditTh: 0 },
      { accountId: 1690, debitTh: 0, creditTh: 500_000 },
    ]);
    expect(openingLines({ ...laptop, purchaseInLedger: true, purchaseDate: "2026-11-20" }, "2026-11-30", accounts).lines).toEqual([]);
  });

  it("says where each asset stands", () => {
    const a = { accountId: 1630, cost: 100, purchaseDate: "2026-01-01", lifeMonths: 12, purchaseInLedger: false, hasOpening: false };
    expect(fixedAssetStatus(a)).toBe("not_in_books");
    expect(fixedAssetStatus({ ...a, hasOpening: true })).toBe("in_books");
    expect(fixedAssetStatus({ ...a, purchaseInLedger: true })).toBe("in_books");
    expect(fixedAssetStatus({ ...a, accountId: null })).toBe("no_account");
    expect(fixedAssetStatus({ ...a, lifeMonths: null })).toBe("incomplete");
  });
});

// 0.5.86 (A7 part 3): the month-ends the job owes.
import { dueMonthEnds } from "@/lib/fixedAssetsDisplay";
describe("dueMonthEnds", () => {
  it("lists each ended month-end after the start", () => {
    expect(dueMonthEnds("2026-09-30", "2026-12-06")).toEqual(["2026-10-31", "2026-11-30"]);
    expect(dueMonthEnds("2026-11-30", "2026-12-06")).toEqual([]);
    expect(dueMonthEnds("2026-11-30", "2026-12-31")).toEqual([]);
    expect(dueMonthEnds("2026-11-30", "2027-01-01")).toEqual(["2026-12-31"]);
    expect(dueMonthEnds("2027-12-31", "2028-03-01")).toEqual(["2028-01-31", "2028-02-29"]);
  });
});
