import { describe, expect, it } from "vitest";
import { computeStepProgress, planTypeFromParam, prerequisitesSatisfied } from "./planDisplay";

describe("planTypeFromParam", () => {
  it("takes a known type as is", () => {
    expect(planTypeFromParam("idea")).toBe("idea");
    expect(planTypeFromParam("strategy")).toBe("strategy");
  });

  it("falls back to process when missing or unknown", () => {
    expect(planTypeFromParam(null)).toBe("process");
    expect(planTypeFromParam(undefined)).toBe("process");
    expect(planTypeFromParam("")).toBe("process");
    expect(planTypeFromParam("Idea")).toBe("process");
  });
});

describe("computeStepProgress", () => {
  it("returns 0 for no steps at all", () => {
    expect(computeStepProgress([])).toBe(0);
  });

  it("returns 0 when every step is skipped or n/a", () => {
    expect(
      computeStepProgress([
        { status: "skipped", requires_deliverable: false },
        { status: "na", requires_deliverable: true },
      ])
    ).toBe(0);
  });

  it("weighs plain steps equally with a simple done/total ratio", () => {
    expect(
      computeStepProgress([
        { status: "done", requires_deliverable: false },
        { status: "pending", requires_deliverable: false },
      ])
    ).toBe(50);
  });

  it("counts a step requiring a deliverable twice toward numerator and denominator", () => {
    // One plain done (weight 1) + one deliverable-done (weight 2) = 3/3 = 100%.
    expect(
      computeStepProgress([
        { status: "done", requires_deliverable: false },
        { status: "done", requires_deliverable: true },
      ])
    ).toBe(100);
  });

  it("excludes skipped/na steps from both numerator and denominator", () => {
    // Only the pending deliverable step counts: 0 done / 2 weight = 0%.
    expect(
      computeStepProgress([
        { status: "pending", requires_deliverable: true },
        { status: "skipped", requires_deliverable: true },
        { status: "na", requires_deliverable: false },
      ])
    ).toBe(0);
  });

  it("rounds a partial weighted ratio to the nearest percent", () => {
    // done weight 1 (plain) out of total weight 3 (plain + deliverable) = 33.33% -> 33.
    expect(
      computeStepProgress([
        { status: "done", requires_deliverable: false },
        { status: "pending", requires_deliverable: true },
      ])
    ).toBe(33);
  });
});

describe("prerequisitesSatisfied", () => {
  it("is true with no prerequisites", () => {
    expect(prerequisitesSatisfied([])).toBe(true);
  });

  it("is true when every prerequisite is done, skipped, or n/a", () => {
    expect(
      prerequisitesSatisfied([{ status: "done" }, { status: "skipped" }, { status: "na" }])
    ).toBe(true);
  });

  it("is false when any prerequisite is still pending", () => {
    expect(prerequisitesSatisfied([{ status: "done" }, { status: "pending" }])).toBe(false);
  });

  it("is false when any prerequisite is blocked", () => {
    expect(prerequisitesSatisfied([{ status: "blocked" }])).toBe(false);
  });
});

describe("meeting steps (0.5.0)", () => {
  it("count Attended as done and leave Cancelled out", () => {
    expect(
      computeStepProgress([
        { status: "attended", requires_deliverable: false },
        { status: "pending", requires_deliverable: false },
        { status: "cancelled", requires_deliverable: false },
      ])
    ).toBe(50);
  });

  it("satisfy a prerequisite once Attended or Cancelled, not while Attending Now", () => {
    expect(prerequisitesSatisfied([{ status: "attended" }, { status: "cancelled" }])).toBe(true);
    expect(prerequisitesSatisfied([{ status: "attending" }])).toBe(false);
  });
});
