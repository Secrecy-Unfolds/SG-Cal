import { describe, expect, it } from "vitest";
import { checkInBarHiddenKey, isCheckInBarHidden, PRESENCE_MIN_GAP_MS, shouldReportPresence } from "./checkInBar";

describe("check-in bar hiding", () => {
  it("is per person", () => {
    expect(checkInBarHiddenKey(7)).not.toBe(checkInBarHiddenKey(8));
  });

  it("hides only on the day it was hidden", () => {
    expect(isCheckInBarHidden("2026-12-15", "2026-12-15")).toBe(true);
    expect(isCheckInBarHidden("2026-12-14", "2026-12-15")).toBe(false);
    expect(isCheckInBarHidden(null, "2026-12-15")).toBe(false);
  });
});

describe("shouldReportPresence", () => {
  it("reports the first time", () => {
    expect(shouldReportPresence(null, 1_000)).toBe(true);
  });

  it("waits the minimum gap between reports", () => {
    const t = 10_000_000;
    expect(shouldReportPresence(t, t + PRESENCE_MIN_GAP_MS - 1)).toBe(false);
    expect(shouldReportPresence(t, t + PRESENCE_MIN_GAP_MS)).toBe(true);
  });
});
