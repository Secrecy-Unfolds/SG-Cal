import { afterEach, describe, expect, it, vi } from "vitest";

// 0.5.38: job and pay changes carry the date they take effect. The change
// log stores it on those rows only, and the Employee profile's history dates
// each change by it (falling back to the date it was saved).

const query = vi.fn();
vi.mock("@/lib/db", () => ({ query: (...a: unknown[]) => query(...a) }));

import { logFieldDiffs } from "@/lib/auditLog";
import { careerTimeline, salaryTimeline, type ChangeRow } from "@/lib/reports/profileExtras";

afterEach(() => vi.clearAllMocks());

describe("logFieldDiffs with an effective date", () => {
  it("puts the date on the listed fields' rows only", async () => {
    query.mockResolvedValue({ rows: [] });
    await logFieldDiffs(
      "employee_details",
      7,
      { salary: "1000.000", position: "Senior", religion: "" },
      { salary: 1200, position: "Lead", religion: "Islam" },
      ["salary", "position", "religion"],
      1,
      "zz_hr",
      { date: "2026-01-01", fields: ["salary", "position"] }
    );
    const byField = Object.fromEntries(query.mock.calls.map(([, p]) => [p[2], p[7]]));
    expect(byField).toEqual({ salary: "2026-01-01", position: "2026-01-01", religion: null });
  });

  it("stores no date when none is given", async () => {
    query.mockResolvedValue({ rows: [] });
    await logFieldDiffs("employee_details", 7, { salary: "1" }, { salary: 2 }, ["salary"], 1, "zz_hr");
    expect(query.mock.calls[0][1][7]).toBeNull();
  });
});

describe("the profile's history", () => {
  const row = (field: string, o: string | null, n: string | null, saved: string, effective: string | null = null): ChangeRow => ({
    field,
    old_value: o,
    new_value: n,
    changed_at: new Date(`${saved}T06:00:00Z`),
    effective_date: effective,
  });

  it("dates a change by when it took effect, else by when it was saved", () => {
    const t = salaryTimeline({ salary: "1300.000", salary_currency: "OMR", join_date: "2021-03-14" }, [
      row("salary", "1000.000", "1200.000", "2026-11-26", "2026-01-01"),
      row("salary", "1200.000", "1300.000", "2026-11-27"),
    ]);
    expect(t.entries.map((e) => [e.date, e.label])).toEqual([
      ["Mar 14, 2021", "Starting salary"],
      ["Jan 01, 2026", "Increment"],
      ["Nov 27, 2026", "Increment"],
    ]);
  });

  it("uses the effective date for a job change saved together with others", () => {
    const names = { titles: new Map([[1, "Engineer"], [2, "Senior Engineer"]]), departments: new Map([[4, "Ops"]]) };
    const t = careerTimeline({ job_title_id: 2, position: "", department_id: 4, join_date: "2020-05-01" }, [
      row("job_title_id", "1", "2", "2026-11-26", "2025-07-01"),
    ], names);
    expect(t.entries.at(-1)?.date).toBe("Jul 01, 2025");
  });
});
