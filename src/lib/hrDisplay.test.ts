import { describe, expect, it } from "vitest";
import { computeLeaveBalance, countLeaveDays, countLeaveDaysInYear, countedPeriodEnd, formatDays } from "./hrDisplay";

describe("countLeaveDays", () => {
  it("counts Sunday-Thursday working days, skipping Friday/Saturday", () => {
    // 2026-01-04 (Sun) .. 2026-01-10 (Sat): Sun/Mon/Tue/Wed/Thu count, Fri/Sat don't.
    expect(countLeaveDays("2026-01-04", "2026-01-10", [])).toBe(5);
  });

  it("counts a single working day as 1", () => {
    expect(countLeaveDays("2026-01-04", "2026-01-04", [])).toBe(1);
  });

  it("counts a single weekend day as 0", () => {
    expect(countLeaveDays("2026-01-09", "2026-01-09", [])).toBe(0); // Friday
  });

  it("skips admin-maintained public holidays that fall on a working day", () => {
    expect(countLeaveDays("2026-01-04", "2026-01-08", ["2026-01-06"])).toBe(4);
  });

  it("does not double-skip a holiday that already falls on a weekend", () => {
    expect(countLeaveDays("2026-01-04", "2026-01-10", ["2026-01-09"])).toBe(5);
  });
});

describe("countLeaveDaysInYear", () => {
  it("counts the full range when it's entirely inside the year", () => {
    expect(countLeaveDaysInYear("2026-01-04", "2026-01-08", [], 2026)).toBe(5);
  });

  it("clips a range spanning New Year to only the days inside the given year", () => {
    // 2025-12-28 (Sun) .. 2026-01-04 (Sun): only 2026-01-01 (Thu) .. 2026-01-04 (Sun) counts toward 2026.
    expect(countLeaveDaysInYear("2025-12-28", "2026-01-04", [], 2026)).toBe(2);
  });

  it("returns 0 when the range doesn't touch the given year at all", () => {
    expect(countLeaveDaysInYear("2025-01-01", "2025-01-10", [], 2026)).toBe(0);
  });
});

describe("computeLeaveBalance", () => {
  const holidays: string[] = [];

  it("sums approved days into used and pending days separately, ignoring rejected", () => {
    const balance = computeLeaveBalance(
      20,
      [
        { start_date: "2026-01-04", end_date: "2026-01-08", status: "approved" }, // Sun-Thu, 5 working days
        { start_date: "2026-01-11", end_date: "2026-01-11", status: "pending" }, // 1 working day
        { start_date: "2026-01-18", end_date: "2026-01-18", status: "rejected" }, // ignored
      ],
      holidays,
      2026
    );
    expect(balance).toEqual({ year: 2026, allowance: 20, used: 5, pending: 1, remaining: 15 });
  });

  it("returns a null remaining balance when no allowance is set", () => {
    const balance = computeLeaveBalance(
      null,
      [{ start_date: "2026-01-04", end_date: "2026-01-04", status: "approved" }],
      holidays,
      2026
    );
    expect(balance.allowance).toBeNull();
    expect(balance.remaining).toBeNull();
    expect(balance.used).toBe(1);
  });

  it("only counts requests falling within the given year", () => {
    const balance = computeLeaveBalance(
      10,
      [{ start_date: "2025-06-01", end_date: "2025-06-05", status: "approved" }],
      holidays,
      2026
    );
    expect(balance.used).toBe(0);
    expect(balance.remaining).toBe(10);
  });
});

describe("formatDays", () => {
  it("formats a whole number without decimals", () => {
    expect(formatDays(3)).toBe("3 days");
  });

  it("formats a singular day without the plural", () => {
    expect(formatDays(1)).toBe("1 day");
  });

  it("formats a fractional count to one decimal place", () => {
    expect(formatDays(2.5)).toBe("2.5 days");
  });

  it("formats zero as plural", () => {
    expect(formatDays(0)).toBe("0 days");
  });
});

describe("countedPeriodEnd", () => {
  it("returns the period's own end once the period is over", () => {
    expect(countedPeriodEnd("2026-09-01", "2026-09-30", "2026-10-20")).toBe("2026-09-30");
  });

  it("returns yesterday while the period is still running", () => {
    expect(countedPeriodEnd("2026-10-01", "2026-10-31", "2026-10-20")).toBe("2026-10-19");
  });

  it("returns yesterday on the period's last day (today hasn't finished)", () => {
    expect(countedPeriodEnd("2026-10-01", "2026-10-31", "2026-10-31")).toBe("2026-10-30");
  });

  it("returns null on the period's first day — nothing has finished yet", () => {
    expect(countedPeriodEnd("2026-10-01", "2026-10-31", "2026-10-01")).toBeNull();
  });

  it("returns null for a period that hasn't started", () => {
    expect(countedPeriodEnd("2026-11-01", "2026-11-30", "2026-10-20")).toBeNull();
  });

  it("crosses a month boundary for yesterday", () => {
    expect(countedPeriodEnd("2026-10-15", "2026-11-15", "2026-11-01")).toBe("2026-10-31");
  });
});
