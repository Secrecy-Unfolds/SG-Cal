import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeDepreciatedValue, isAssetType } from "./inventoryDisplay";

describe("computeDepreciatedValue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("depreciates straight-line by whole months elapsed", () => {
    // Purchased 2026-01-01, 12-month useful life, 6 full months elapsed by 2026-07-01.
    expect(computeDepreciatedValue(1200, "2026-01-01", 12)).toBe(600);
  });

  it("clamps to the purchase cost when no time has elapsed yet", () => {
    expect(computeDepreciatedValue(1200, "2026-07-01", 12)).toBe(1200);
  });

  it("clamps to zero once useful life has fully elapsed", () => {
    expect(computeDepreciatedValue(1200, "2020-01-01", 12)).toBe(0);
  });

  it("returns null when useful life is zero or negative", () => {
    expect(computeDepreciatedValue(1200, "2026-01-01", 0)).toBeNull();
    expect(computeDepreciatedValue(1200, "2026-01-01", -5)).toBeNull();
  });

  it("returns null for a non-finite purchase cost", () => {
    expect(computeDepreciatedValue(NaN, "2026-01-01", 12)).toBeNull();
  });

  it("returns null for an invalid purchase date", () => {
    expect(computeDepreciatedValue(1200, "not-a-date", 12)).toBeNull();
  });
});

describe("isAssetType", () => {
  it("accepts the three known asset types", () => {
    expect(isAssetType("fixed")).toBe(true);
    expect(isAssetType("depreciating")).toBe(true);
    expect(isAssetType("consumable")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isAssetType("intangible")).toBe(false);
    expect(isAssetType(undefined)).toBe(false);
  });
});
