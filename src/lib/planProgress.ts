import { query } from "@/lib/db";
import { computeStepProgress, type StepStatus } from "@/lib/planDisplay";
import { isDoneStatus } from "@/lib/itemStatus";

// "Compute live, don't store derived state" — same precedent as
// depreciation/capital-needed/invoice-balances elsewhere in this app (see
// docs/erp-v3-roadmap.md). A flat plan's (Process/Idea/Stage) `progress`
// is its own steps' weighted progress (computeStepProgress — a step
// requiring a deliverable counts 2x a plain step, confirmed 2026-09-29);
// a Milestone's/Strategy's `progress` pools every step across its whole
// subtree into one weighted ratio, rather than averaging its children's
// percentages (confirmed 2026-09-29, docs/structural-fixes.md's
// "progress-weighting adjustments" — a 20-step Stage should influence its
// Milestone more than a 2-step Stage). `total`/`done` are unchanged from
// the original v3 design and stay plain counts throughout — "how many
// children" / "how many are fully at 100%" one level up from steps — only
// `progress` reflects the new weighting; see PlanProgressBar.tsx, which
// renders `total`/`done` as literal "X/Y ... done" text.
export type PlanProgress = { total: number; done: number; progress: number };

// A step's status (0.4.73) and requires_deliverable (0.4.74) are its event's.
const STEP_STATUS_SELECT = `SELECT s.plan_id, e.status, e.requires_deliverable FROM steps s JOIN events e ON e.id = s.event_id`;

export async function getPlanProgress(planId: number): Promise<PlanProgress> {
  const map = await getPlanProgressForPlans([planId]);
  return map[planId] ?? { total: 0, done: 0, progress: 0 };
}

export async function getPlanProgressForPlans(planIds: number[]): Promise<Record<number, PlanProgress>> {
  const result: Record<number, PlanProgress> = {};
  for (const id of planIds) result[id] = { total: 0, done: 0, progress: 0 };
  if (planIds.length === 0) return result;

  const res = await query<{ plan_id: number; status: StepStatus; requires_deliverable: boolean }>(
    `${STEP_STATUS_SELECT} WHERE s.plan_id = ANY($1::int[])`,
    [planIds]
  );

  const grouped = new Map<number, { status: StepStatus; requires_deliverable: boolean }[]>();
  for (const row of res.rows) {
    const list = grouped.get(row.plan_id) ?? [];
    list.push({ status: row.status, requires_deliverable: row.requires_deliverable });
    grouped.set(row.plan_id, list);
  }

  for (const id of planIds) {
    const steps = grouped.get(id) ?? [];
    result[id] = {
      total: steps.length,
      done: steps.filter((s) => isDoneStatus(s.status)).length,
      progress: computeStepProgress(steps),
    };
  }
  return result;
}

export async function getMilestoneProgress(milestoneId: number): Promise<PlanProgress> {
  const map = await getMilestoneProgressForMilestones([milestoneId]);
  return map[milestoneId] ?? { total: 0, done: 0, progress: 0 };
}

// A Milestone's `progress` pools every step across ALL of its Stages into
// one weighted ratio (confirmed 2026-09-29 — a Stage with 20 steps should
// influence its Milestone more than a 2-step Stage; a plain average of
// Stage percentages wouldn't reflect that). `total`/`done` stay unchanged
// — "how many Stages" / "how many Stages are at 100%", the literal counts
// PlanProgressBar renders as "X/Y stages done" — only `progress` pools.
export async function getMilestoneProgressForMilestones(
  milestoneIds: number[]
): Promise<Record<number, PlanProgress>> {
  const result: Record<number, PlanProgress> = {};
  for (const id of milestoneIds) result[id] = { total: 0, done: 0, progress: 0 };
  if (milestoneIds.length === 0) return result;

  const stagesRes = await query<{ id: number; parent_milestone_id: number }>(
    `SELECT id, parent_milestone_id FROM plans WHERE parent_milestone_id = ANY($1::int[])`,
    [milestoneIds]
  );
  const stageIds = stagesRes.rows.map((r) => r.id);
  const stageProgress = await getPlanProgressForPlans(stageIds);
  const stepsRes = stageIds.length
    ? await query<{ plan_id: number; status: StepStatus; requires_deliverable: boolean }>(
        `${STEP_STATUS_SELECT} WHERE s.plan_id = ANY($1::int[])`,
        [stageIds]
      )
    : { rows: [] };

  const stageToMilestone = new Map(stagesRes.rows.map((r) => [r.id, r.parent_milestone_id]));
  const percentagesByMilestone = new Map<number, number[]>();
  for (const row of stagesRes.rows) {
    const list = percentagesByMilestone.get(row.parent_milestone_id) ?? [];
    list.push(stageProgress[row.id].progress);
    percentagesByMilestone.set(row.parent_milestone_id, list);
  }
  const stepsByMilestone = new Map<number, { status: StepStatus; requires_deliverable: boolean }[]>();
  for (const step of stepsRes.rows) {
    const milestoneId = stageToMilestone.get(step.plan_id);
    if (milestoneId === undefined) continue;
    const list = stepsByMilestone.get(milestoneId) ?? [];
    list.push({ status: step.status, requires_deliverable: step.requires_deliverable });
    stepsByMilestone.set(milestoneId, list);
  }
  for (const id of milestoneIds) {
    const percentages = percentagesByMilestone.get(id) ?? [];
    result[id] = {
      total: percentages.length,
      done: percentages.filter((p) => p === 100).length,
      progress: computeStepProgress(stepsByMilestone.get(id) ?? []),
    };
  }
  return result;
}

export async function getStrategyProgress(strategyPlanId: number): Promise<PlanProgress> {
  const map = await getStrategyProgressForPlans([strategyPlanId]);
  return map[strategyPlanId] ?? { total: 0, done: 0, progress: 0 };
}

// Same pooling as getMilestoneProgressForMilestones, one level deeper:
// `progress` pools every step across every Stage under every one of this
// Strategy's Milestones. `total`/`done` stay "how many Milestones" / "how
// many Milestones are at 100%", from getMilestoneProgressForMilestones's
// own per-milestone percentages, unchanged.
export async function getStrategyProgressForPlans(strategyPlanIds: number[]): Promise<Record<number, PlanProgress>> {
  const result: Record<number, PlanProgress> = {};
  for (const id of strategyPlanIds) result[id] = { total: 0, done: 0, progress: 0 };
  if (strategyPlanIds.length === 0) return result;

  const milestonesRes = await query<{ id: number; strategy_plan_id: number }>(
    `SELECT id, strategy_plan_id FROM milestones WHERE strategy_plan_id = ANY($1::int[])`,
    [strategyPlanIds]
  );
  const milestoneIds = milestonesRes.rows.map((r) => r.id);
  const milestoneProgress = await getMilestoneProgressForMilestones(milestoneIds);

  const stagesRes = milestoneIds.length
    ? await query<{ id: number; parent_milestone_id: number }>(
        `SELECT id, parent_milestone_id FROM plans WHERE parent_milestone_id = ANY($1::int[])`,
        [milestoneIds]
      )
    : { rows: [] };
  const stageIds = stagesRes.rows.map((r) => r.id);
  const stepsRes = stageIds.length
    ? await query<{ plan_id: number; status: StepStatus; requires_deliverable: boolean }>(
        `${STEP_STATUS_SELECT} WHERE s.plan_id = ANY($1::int[])`,
        [stageIds]
      )
    : { rows: [] };

  const stageToMilestone = new Map(stagesRes.rows.map((r) => [r.id, r.parent_milestone_id]));
  const milestoneToStrategy = new Map(milestonesRes.rows.map((r) => [r.id, r.strategy_plan_id]));
  const percentagesByStrategy = new Map<number, number[]>();
  for (const row of milestonesRes.rows) {
    const list = percentagesByStrategy.get(row.strategy_plan_id) ?? [];
    list.push(milestoneProgress[row.id].progress);
    percentagesByStrategy.set(row.strategy_plan_id, list);
  }
  const stepsByStrategy = new Map<number, { status: StepStatus; requires_deliverable: boolean }[]>();
  for (const step of stepsRes.rows) {
    const milestoneId = stageToMilestone.get(step.plan_id);
    const strategyId = milestoneId !== undefined ? milestoneToStrategy.get(milestoneId) : undefined;
    if (strategyId === undefined) continue;
    const list = stepsByStrategy.get(strategyId) ?? [];
    list.push({ status: step.status, requires_deliverable: step.requires_deliverable });
    stepsByStrategy.set(strategyId, list);
  }
  for (const id of strategyPlanIds) {
    const percentages = percentagesByStrategy.get(id) ?? [];
    result[id] = {
      total: percentages.length,
      done: percentages.filter((p) => p === 100).length,
      progress: computeStepProgress(stepsByStrategy.get(id) ?? []),
    };
  }
  return result;
}
