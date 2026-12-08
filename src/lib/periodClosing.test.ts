import { describe, expect, it } from "vitest";
import { CLOSED_PERIOD_MESSAGE, closedPeriodError } from "@/lib/periodClosing";

// 0.5.67: the shared closed-period check every money form uses. A date it
// can't read is left to the route's own checks, without asking the database.
describe("closedPeriodError", () => {
  it("leaves a missing or malformed date alone", async () => {
    expect(await closedPeriodError(undefined)).toBeNull();
    expect(await closedPeriodError(null)).toBeNull();
    expect(await closedPeriodError("")).toBeNull();
    expect(await closedPeriodError("2001/01/15")).toBeNull();
    expect(await closedPeriodError("15-01-2001")).toBeNull();
  });

  it("says what to do", () => {
    expect(CLOSED_PERIOD_MESSAGE).toBe(
      "This date falls inside a closed accounting period. Reopen the period first, or choose a later date."
    );
  });
});
