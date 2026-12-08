import { PLAN_TYPE_LABELS } from "@/lib/planDisplay";
import { formatMuscatDateTime } from "@/lib/time";
import type { GraphFrame, TreeNode } from "@/lib/planGraph";
import type { PreviewPlan, PreviewStep } from "@/lib/imports/types";

// The plans import's preview as the plan pages' own graph (0.5.20, the
// user: "give a preview of the graph before creating it"): one graph per
// plan the file touches, Milestone → Stage → step, each box marked New (the
// import will create it), New with a name to check (it looks like an
// existing one: a likely typo), or Exists. Client-safe and pure.

// More steps than this in one plan and the graph stops at stages, with a
// step count on each, so a big file stays readable.
export const PREVIEW_STEP_LIMIT = 60;

const BADGE = {
  new: { label: "New", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  check: { label: "New · check name", className: "bg-amber-500/20 text-amber-800 dark:text-amber-300" },
  exists: { label: "Exists", className: "bg-black/5 text-black/60 dark:bg-white/10 dark:text-white/60" },
  add: { label: "Add", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  update: { label: "Update", className: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  unchanged: { label: "No change", className: "bg-black/5 text-black/60 dark:bg-white/10 dark:text-white/60" },
} as const;

export function boxBadge(box: { isNew: boolean; similarTo: string | null }) {
  return box.isNew ? (box.similarTo ? BADGE.check : BADGE.new) : BADGE.exists;
}

function stepNode(step: PreviewStep): TreeNode {
  return {
    key: `r-${step.row}`,
    kind: "step",
    title: step.title,
    typeLabel: step.stepType === "task" ? "Task" : "Meeting",
    subtitle: formatMuscatDateTime(new Date(step.dueAt)),
    meta: `Row ${step.row}${step.who ? ` · ${step.who}` : ""}`,
    badge: BADGE[step.action],
    prerequisiteKeys: [],
  };
}

const stepCount = (n: number) => `${n} step${n === 1 ? "" : "s"}`;

export function previewTree(plan: PreviewPlan): { frames: GraphFrame[]; nodes: TreeNode[]; stepTotal: number; collapsed: boolean } {
  const allSteps = plan.steps.length + plan.milestones.reduce((n, m) => n + m.stages.reduce((k, g) => k + g.steps.length, 0), 0);
  const collapsed = allSteps > PREVIEW_STEP_LIMIT;
  const frames: GraphFrame[] = [
    { kindLabel: `${PLAN_TYPE_LABELS[plan.planType]} · ${boxBadge(plan).label.toLowerCase()}`, name: plan.name },
  ];
  if (plan.planType !== "strategy") {
    return { frames, nodes: plan.steps.slice(0, PREVIEW_STEP_LIMIT).map(stepNode), stepTotal: allSteps, collapsed };
  }
  const nodes = plan.milestones.map(
    (m): TreeNode => ({
      key: m.key,
      kind: "milestone",
      title: m.name,
      typeLabel: "Milestone",
      badge: boxBadge(m),
      prerequisiteKeys: [],
      children: m.stages.map(
        (g): TreeNode => ({
          key: g.key,
          kind: "stage",
          title: g.name,
          typeLabel: "Stage",
          badge: boxBadge(g),
          meta: collapsed ? stepCount(g.steps.length) : undefined,
          prerequisiteKeys: [],
          children: collapsed ? undefined : g.steps.map(stepNode),
        })
      ),
    })
  );
  return { frames, nodes, stepTotal: allSteps, collapsed };
}
