import { describe, expect, it } from "vitest";
import {
  computeStepProgress,
  isPlanDeleteConfirmed,
  planDeleteMessage,
  planDeleteTitle,
  planTypeFromParam,
  prerequisitesSatisfied,
} from "./planDisplay";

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

describe("planDeleteTitle / planDeleteMessage", () => {
  const none = { milestones: 0, stages: 0, steps: 0, files: 0 };

  it("names the plan type, or stage / milestone", () => {
    expect(planDeleteTitle({ kind: "plan", name: "A", planType: "process", isStage: false })).toBe("Delete process");
    expect(planDeleteTitle({ kind: "plan", name: "A", planType: "idea", isStage: false })).toBe("Delete idea");
    expect(planDeleteTitle({ kind: "plan", name: "A", planType: "process", isStage: true })).toBe("Delete stage");
    expect(planDeleteTitle({ kind: "milestone", name: "A" })).toBe("Delete milestone");
  });

  it("counts what goes with a strategy", () => {
    const msg = planDeleteMessage(
      { kind: "plan", name: "Growth", planType: "strategy", isStage: false },
      { milestones: 2, stages: 1, steps: 5, files: 1 }
    );
    expect(msg).toBe(
      'Delete "Growth"? This also deletes 2 milestones, 1 stage, 5 steps (each with its Calendar entry) and 1 deliverable file. This can\'t be undone.'
    );
  });

  it("says when nothing else goes", () => {
    expect(planDeleteMessage({ kind: "milestone", name: "M1" }, none)).toBe(
      'Delete "M1"? Nothing else is under it. This can\'t be undone.'
    );
    expect(planDeleteMessage({ kind: "plan", name: "P", planType: "process", isStage: false }, { ...none, steps: 1 })).toContain(
      "This also deletes 1 step (each with its Calendar entry)."
    );
  });
});

describe("isPlanDeleteConfirmed", () => {
  const target = { name: "Fleet Plan" };
  const withSteps = { milestones: 0, stages: 0, steps: 12, files: 0 };

  it("needs the exact name and the number of steps", () => {
    expect(isPlanDeleteConfirmed({ name: "Fleet Plan", steps: "12" }, target, withSteps)).toBe(true);
    expect(isPlanDeleteConfirmed({ name: " Fleet Plan ", steps: " 12 " }, target, withSteps)).toBe(true);
    expect(isPlanDeleteConfirmed({ name: "fleet plan", steps: "12" }, target, withSteps)).toBe(false);
    expect(isPlanDeleteConfirmed({ name: "Fleet Plan", steps: "11" }, target, withSteps)).toBe(false);
    expect(isPlanDeleteConfirmed({ name: "Fleet Plan", steps: "" }, target, withSteps)).toBe(false);
    expect(isPlanDeleteConfirmed({ name: "Fleet Plan", steps: "12.0" }, target, withSteps)).toBe(false);
  });

  it("needs only the name when no steps go with it", () => {
    const none = { milestones: 3, stages: 2, steps: 0, files: 0 };
    expect(isPlanDeleteConfirmed({ name: "Fleet Plan", steps: "" }, target, none)).toBe(true);
    expect(isPlanDeleteConfirmed({ name: "Fleet", steps: "" }, target, none)).toBe(false);
  });
});
