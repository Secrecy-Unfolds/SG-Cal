import { describe, expect, it } from "vitest";
import { PREVIEW_STEP_LIMIT, previewTree } from "@/lib/imports/planPreviewTree";
import type { PreviewPlan, PreviewStep } from "@/lib/imports/types";

const step = (row: number, action: PreviewStep["action"] = "add"): PreviewStep => ({
  row,
  title: `Step ${row}`,
  stepType: row % 2 ? "task" : "meeting",
  action,
  dueAt: "2030-02-01T05:00:00.000Z",
  who: "ali",
});

const strategy = (steps: PreviewStep[]): PreviewPlan => ({
  key: "p-1",
  planType: "strategy",
  name: "Q1 Growth",
  isNew: false,
  similarTo: null,
  steps: [],
  milestones: [
    {
      key: "m-1",
      name: "Hire",
      isNew: true,
      similarTo: null,
      stages: [{ key: "g-1", name: "Interviews", isNew: true, similarTo: "Interview", steps }],
    },
  ],
});

describe("previewTree", () => {
  it("draws a Strategy as Milestone → Stage → step, each box marked", () => {
    const { frames, nodes, collapsed } = previewTree(strategy([step(2), step(3, "update")]));
    expect(frames).toEqual([{ kindLabel: "Strategy · exists", name: "Q1 Growth" }]);
    expect(collapsed).toBe(false);
    const [milestone] = nodes;
    expect(milestone).toMatchObject({ kind: "milestone", title: "Hire", badge: { label: "New" } });
    const [stage] = milestone.children!;
    expect(stage).toMatchObject({ kind: "stage", title: "Interviews", badge: { label: "New · check name" } });
    expect(stage.children!.map((s) => [s.key, s.badge?.label, s.meta])).toEqual([
      ["r-2", "Add", "Row 2 · ali"],
      ["r-3", "Update", "Row 3 · ali"],
    ]);
  });

  it("stops at stages, with a count, when a plan has many steps", () => {
    const many = Array.from({ length: PREVIEW_STEP_LIMIT + 1 }, (_, i) => step(i + 2));
    const { nodes, collapsed, stepTotal } = previewTree(strategy(many));
    expect(collapsed).toBe(true);
    expect(stepTotal).toBe(PREVIEW_STEP_LIMIT + 1);
    const stage = nodes[0].children![0];
    expect(stage.children).toBeUndefined();
    expect(stage.meta).toBe(`${PREVIEW_STEP_LIMIT + 1} steps`);
  });

  it("draws a Process's steps directly inside it", () => {
    const process: PreviewPlan = { key: "p-2", planType: "process", name: "Onboarding", isNew: true, similarTo: null, milestones: [], steps: [step(2)] };
    const { frames, nodes } = previewTree(process);
    expect(frames).toEqual([{ kindLabel: "Process · new", name: "Onboarding" }]);
    expect(nodes.map((n) => [n.kind, n.title])).toEqual([["step", "Step 2"]]);
  });
});
