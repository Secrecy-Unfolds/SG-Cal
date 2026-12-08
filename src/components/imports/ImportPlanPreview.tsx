"use client";

import PlanHierarchyGraph from "@/components/plans/PlanHierarchyGraph";
import { PLAN_TYPE_LABELS } from "@/lib/planDisplay";
import { PREVIEW_STEP_LIMIT, boxBadge, previewTree } from "@/lib/imports/planPreviewTree";
import type { PreviewPlan } from "@/lib/imports/types";

// The plans import's preview drawn as the plan pages' graph (0.5.20): what
// the file will build, before anything is created. One graph per plan.

const CAPTION =
  "Preview only: nothing is created until you import. “New” boxes don't exist yet and will be created; “Exists” ones are already in the app. An amber box has a name like an existing one; check it isn't a typo.";

export default function ImportPlanPreview({ plans }: { plans: PreviewPlan[] }) {
  return (
    <div className="space-y-6">
      {plans.map((plan) => {
        const { frames, nodes, stepTotal, collapsed } = previewTree(plan);
        const badge = boxBadge(plan);
        return (
          <div key={plan.key} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-[10px] uppercase tracking-wide font-semibold text-black/50 dark:text-white/50">
                {PLAN_TYPE_LABELS[plan.planType]}
              </span>
              <span className="font-medium">{plan.name}</span>
              <span className={`text-[10px] rounded-full px-2 py-0.5 font-medium ${badge.className}`}>{badge.label}</span>
              {plan.similarTo && (
                <span className="text-xs text-amber-700 dark:text-amber-300">looks like “{plan.similarTo}”</span>
              )}
              <span className="text-xs text-black/40 dark:text-white/40">
                {stepTotal} step{stepTotal === 1 ? "" : "s"} from this file
                {collapsed && plan.planType === "strategy" ? ", shown as a count on each stage" : ""}
                {collapsed && plan.planType !== "strategy" ? `, the first ${PREVIEW_STEP_LIMIT} shown` : ""}
              </span>
            </div>
            <PlanHierarchyGraph
              nodes={nodes}
              frames={frames}
              onSelectNode={() => {}}
              caption={CAPTION}
              heightClass="h-[55vh] min-h-[360px]"
              emptyMessage="No steps from this file."
            />
          </div>
        );
      })}
    </div>
  );
}
