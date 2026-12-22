// Client-safe Process/Strategy/Idea constants/types — no server-only
// imports (mirrors eventDisplay.ts's split from events.ts).
import {
  ITEM_STATUSES,
  ITEM_STATUS_LABELS,
  ITEM_STATUS_BADGE_CLASS,
  isItemStatus,
  isDoneStatus,
  isDroppedStatus,
  isFinishedStatus,
  type ItemStatus,
} from "@/lib/itemStatus";

export type PlanType = "process" | "strategy" | "idea";

export const PLAN_TYPES: PlanType[] = ["process", "strategy", "idea"];

export const PLAN_TYPE_LABELS: Record<PlanType, string> = {
  process: "Process",
  strategy: "Strategy",
  idea: "Idea",
};

export function isPlanType(value: unknown): value is PlanType {
  return PLAN_TYPES.includes(value as PlanType);
}

// /plans's open tab, from its `?type=` (Process when missing or unknown).
// The one rule for both plans/page.tsx (which type's first page it loads)
// and PlansListClient (which tab shows as open) — they must agree, or a
// refresh fills one tab with another type's plans.
export function planTypeFromParam(value: string | null | undefined): PlanType {
  return isPlanType(value) ? value : "process";
}

// Since 0.4.73 a step's status is its event's, from the one list every
// calendar item shares (lib/itemStatus.ts); these names stay so existing
// imports keep working. Skipped/N/A satisfy downstream prerequisites but
// are excluded from the progress percentage (see computeStepProgress).
export type StepStatus = ItemStatus;
export const STEP_STATUSES = ITEM_STATUSES;
export const STEP_STATUS_LABELS = ITEM_STATUS_LABELS;
export const isStepStatus = isItemStatus;
export const STEP_STATUS_BADGE_CLASS = ITEM_STATUS_BADGE_CLASS;

// Why a step's "mark done" is currently disabled, mirrored client-side
// from the same gate lib/planSteps.ts's status-transition route enforces
// server-side (the API call remains the actual authority — this is only
// used to explain/disable the checkbox proactively).
export type StepDoneBlockReason = "prerequisite_unmet" | "deliverable_incomplete" | "milestone_prerequisite_unmet";

export const STEP_DONE_BLOCK_REASON_LABELS: Record<StepDoneBlockReason, string> = {
  prerequisite_unmet: "Waiting on a prerequisite step",
  deliverable_incomplete: "Deliverable not filled in yet",
  milestone_prerequisite_unmet: "This Stage's Milestone is waiting on a prerequisite Milestone",
};

// The same reason, worded for the kind of item: a meeting's "deliverable"
// is its Minutes of Meeting.
export function doneBlockedMessage(reason: StepDoneBlockReason, type: "meeting" | "task"): string {
  if (reason === "deliverable_incomplete" && type === "meeting") return "Minutes of Meeting not filled in yet";
  return STEP_DONE_BLOCK_REASON_LABELS[reason];
}

// Both helpers below only ever need a step's status — kept minimal so a
// plain aggregate query (list pages) can build these without joining in
// every step column.
export type StepStub = { status: StepStatus };

// Live prerequisite check — a step satisfies a downstream dependency once
// it's done, skipped, or n/a (confirmed 2026-09-18: skipped/na unblock
// downstream so the chain never permanently wedges; blocked does not).
export function prerequisitesSatisfied(
  prerequisiteSteps: StepStub[]
): boolean {
  // Done/Skipped/N/A for a task, Attended/Cancelled for a meeting (0.5.0).
  return prerequisiteSteps.every((s) => isFinishedStatus(s.status));
}

// Live progress over one plan's/stage's own steps (or, pooled, over every
// step beneath a Milestone/Strategy — see planProgress.ts) — skipped/na
// are excluded from both numerator and denominator (confirmed
// 2026-09-19). A step requiring a deliverable counts double toward both
// numerator (when done) and denominator (confirmed 2026-09-29,
// docs/structural-fixes.md's "progress-weighting adjustments") — a real
// work product is worth more than a plain checkbox.
export function computeStepProgress(steps: { status: StepStatus; requires_deliverable: boolean }[]): number {
  const weight = (s: { requires_deliverable: boolean }) => (s.requires_deliverable ? 2 : 1);
  // Dropped (Skipped/N/A/Cancelled) is left out; done = Done or Attended (0.5.0).
  const counted = steps.filter((s) => !isDroppedStatus(s.status));
  // No steps at all, or every step ended up skipped/na (nothing left that
  // could count as "done") — 0%, not a misleading 100%.
  if (counted.length === 0) return 0;
  const totalWeight = counted.reduce((sum, s) => sum + weight(s), 0);
  const doneWeight = counted.filter((s) => isDoneStatus(s.status)).reduce((sum, s) => sum + weight(s), 0);
  return Math.round((doneWeight / totalWeight) * 100);
}

// What a Delete takes with it, said in its confirm dialog (2026-12-15).
// Mirrors lib/plans.ts deletePlan() and lib/planMilestones.ts
// deleteMilestone(): a plan or stage loses its steps; a strategy also its
// milestones and their stages; a milestone its stages. Every step takes its
// deliverable files and its Calendar entry with it.
export type PlanDeleteTarget =
  | { kind: "plan"; name: string; planType: PlanType; isStage: boolean }
  | { kind: "milestone"; name: string };

export function planDeleteTitle(target: PlanDeleteTarget): string {
  if (target.kind === "milestone") return "Delete milestone";
  if (target.isStage) return "Delete stage";
  return `Delete ${PLAN_TYPE_LABELS[target.planType].toLowerCase()}`;
}

// What goes with it, counted by GET /api/plans/[id]/delete-summary (or the
// milestone one): 0.5.112.
export type PlanDeleteSummary = { milestones: number; stages: number; steps: number; files: number };

function countLabel(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function planDeleteMessage(target: PlanDeleteTarget, summary: PlanDeleteSummary): string {
  const parts: string[] = [];
  if (summary.milestones > 0) parts.push(countLabel(summary.milestones, "milestone", "milestones"));
  if (summary.stages > 0) parts.push(countLabel(summary.stages, "stage", "stages"));
  if (summary.steps > 0) {
    parts.push(`${countLabel(summary.steps, "step", "steps")} (each with its Calendar entry)`);
  }
  if (summary.files > 0) parts.push(countLabel(summary.files, "deliverable file", "deliverable files"));
  const what =
    parts.length === 0
      ? "Nothing else is under it."
      : `This also deletes ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`}.`;
  return `Delete "${target.name}"? ${what} This can't be undone.`;
}

// The delete stays off until the exact name is typed (spaces at the ends
// ignored) and, when steps go with it, their number: the user asked
// (2026-12-15) that a plan can't be deleted by mistake.
export function isPlanDeleteConfirmed(
  typed: { name: string; steps: string },
  target: { name: string },
  summary: PlanDeleteSummary
): boolean {
  if (typed.name.trim() !== target.name.trim()) return false;
  if (summary.steps === 0) return true;
  return /^\d+$/.test(typed.steps.trim()) && Number(typed.steps.trim()) === summary.steps;
}
