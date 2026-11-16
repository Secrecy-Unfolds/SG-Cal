import { describe, expect, it } from "vitest";
import { isDeliverableGateSatisfied } from "@/lib/planDeliverablesDisplay";

const textDef = (text_value: string | null) => ({ kind: "text" as const, text_value, files: [] });
const fileDef = (files: number) => ({
  kind: "pdf" as const,
  text_value: null,
  files: Array.from({ length: files }, () => ({}) as never),
});

describe("isDeliverableGateSatisfied (the same for a Strategy step and a Calendar item)", () => {
  it("passes when nothing is required", () => {
    expect(isDeliverableGateSatisfied({ type: "task", requires_deliverable: false, deliverable_defs: [textDef(null)], minutes_of_meeting: null })).toBe(true);
  });

  it("needs every deliverable of a task filled", () => {
    const base = { type: "task" as const, requires_deliverable: true, minutes_of_meeting: null };
    expect(isDeliverableGateSatisfied({ ...base, deliverable_defs: [textDef("done"), fileDef(1)] })).toBe(true);
    expect(isDeliverableGateSatisfied({ ...base, deliverable_defs: [textDef("  "), fileDef(1)] })).toBe(false);
    expect(isDeliverableGateSatisfied({ ...base, deliverable_defs: [textDef("done"), fileDef(0)] })).toBe(false);
  });

  it("passes a task that requires a deliverable but has none defined", () => {
    expect(isDeliverableGateSatisfied({ type: "task", requires_deliverable: true, deliverable_defs: [], minutes_of_meeting: null })).toBe(true);
  });

  it("needs a meeting's minutes (discussion) — its attachments are optional", () => {
    const base = { type: "meeting" as const, requires_deliverable: true, deliverable_defs: [textDef(null)] };
    expect(isDeliverableGateSatisfied({ ...base, minutes_of_meeting: { discussion: "Agreed the plan" } })).toBe(true);
    expect(isDeliverableGateSatisfied({ ...base, minutes_of_meeting: { discussion: " " } })).toBe(false);
    expect(isDeliverableGateSatisfied({ ...base, minutes_of_meeting: null })).toBe(false);
  });
});
