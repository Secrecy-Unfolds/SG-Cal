import { query } from "@/lib/db";
import { createPlan, listPlans } from "@/lib/plans";
import { createMilestone, createStage, listMilestonesForStrategy, listStagesForMilestone } from "@/lib/planMilestones";
import { createStep, getStepById, listStepsForPlan, updateStep, type StepRow } from "@/lib/planSteps";
import { getEventById, type EventRow, type EventType } from "@/lib/events";
import { PLAN_TYPE_LABELS, type PlanType } from "@/lib/planDisplay";
import { getEmailsByIds, isAdminLevel } from "@/lib/users";
import { sendMail } from "@/lib/mailer";
import { importedEventsEmail, type ImportedEventNotice } from "@/lib/emailTemplates";
import { muscatCellToDate, toMuscatCell } from "@/lib/imports/cells";
import {
  ImportRowError,
  booleanOf,
  listOf,
  numberOf,
  textOf,
  userIdByUsername,
  type AppliedRow,
  type ImportDefinition,
  type ImportRow,
  type ImportRunContext,
} from "@/lib/imports/context";
import { IMPORT_MAX_ROWS, type ImportColumn, type ImportPreview, type PreviewPlan, type PreviewStep } from "@/lib/imports/types";
import { lookalike } from "@/lib/imports/similarity";
import type { ReportRow } from "@/lib/reports/types";

// Strategy / Process / Idea plans import (0.5.17). One row per step, with
// the plan (and, for a Strategy, its milestone and stage) named on every
// row, as planned 2026-11-16: a plan, milestone or stage is created the
// first time a row names one that doesn't exist yet, and later rows (in the
// file or in the app) add steps to it. The same rules as the Plans pages'
// forms, all Admin-level only: createPlan / createMilestone / createStage /
// createStep / updateStep (start dates can't precede their parent's, a task
// step needs an assignee and a due time, a meeting step attendees, ...).
// Prerequisites between steps, milestones and stages stay on the plan page
// (hard to express in a CSV, decided 2026-11-16). With "Update existing
// records" on, a row with a Step ID updates that step. Everyone on an added
// or changed step gets ONE summary email (the same as the Calendar import).

const TYPE_LABELS: Record<EventType, string> = { meeting: "Meeting", task: "Task" };
const PLAN_TYPES: PlanType[] = ["strategy", "process", "idea"];

const COLUMNS: ImportColumn[] = [
  {
    key: "step_id",
    header: "Step ID",
    type: "integer",
    note: "Leave blank for a new step. Filled in by Download current records; with Update existing records on, finds that step.",
  },
  {
    key: "plan_type",
    header: "Plan type",
    type: "choice",
    choices: PLAN_TYPES.map((t) => PLAN_TYPE_LABELS[t]),
    required: "always",
  },
  { key: "plan", header: "Plan", type: "text", required: "always", note: "Created if no plan of this type has this name yet." },
  { key: "milestone", header: "Milestone", type: "text", note: "Strategy only (required there). Created if the plan has none by this name." },
  { key: "stage", header: "Stage", type: "text", note: "Strategy only (required there). Created if the milestone has none by this name." },
  { key: "title", header: "Step", type: "text", required: "new", note: "The step's title." },
  { key: "step_type", header: "Step type", type: "choice", choices: ["Meeting", "Task"], required: "new" },
  { key: "start", header: "Start", type: "datetime", required: "new", note: "Oman time. Not before the plan's, milestone's or stage's start." },
  { key: "end", header: "End", type: "datetime", note: "A task step's due time (required for a task). Oman time." },
  { key: "description", header: "Description", type: "text" },
  { key: "assignee", header: "Assignee", type: "username", note: "Task steps (required there)." },
  { key: "attendees", header: "Attendees", type: "usernames", note: "Meeting steps (at least one). Usernames separated by ;" },
  { key: "needs_deliverable", header: "Needs deliverable", type: "boolean", note: "yes: Done waits for the deliverable (task) or minutes (meeting)." },
];

const HEADER: Record<string, string> = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header]));

function planTypeOf(row: ImportRow): PlanType {
  const label = textOf(row, "plan_type");
  return PLAN_TYPES.find((t) => PLAN_TYPE_LABELS[t] === label) ?? "process";
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// What this run has created and what each new name looks like, kept so the
// preview can mark new boxes and later rows know a plan is new from this
// file (0.5.20). Keys: "p-<plan id>", "m-<milestone id>", "g-<stage id>".
type PreviewStageBuild = { key: string; name: string; steps: PreviewStep[] };
type PreviewMilestoneBuild = { key: string; name: string; stages: Map<number, PreviewStageBuild> };
type PreviewPlanBuild = {
  key: string;
  planType: PlanType;
  name: string;
  milestones: Map<number, PreviewMilestoneBuild>;
  steps: PreviewStep[];
};
type RunState = {
  created: Set<string>;
  similarTo: Map<string, string>;
  tree: Map<number, PreviewPlanBuild>;
};

function runState(ctx: ImportRunContext): RunState {
  let state = ctx.scratch.get("plans") as RunState | undefined;
  if (!state) {
    state = { created: new Set(), similarTo: new Map(), tree: new Map() };
    ctx.scratch.set("plans", state);
  }
  return state;
}

type Located = {
  type: PlanType;
  plan: { id: number; name: string };
  milestone: { id: number; name: string } | null;
  stage: { id: number; name: string } | null;
  planId: number; // where the step goes: the stage, or the plan itself
  path: string;
  created: string[];
};

// Before creating a plan, milestone or stage: warn if its name looks like a
// sibling that already exists, or one an earlier row of this file created
// (likely a typo that would make a duplicate).
function warnIfLookalike(ctx: ImportRunContext, key: string, what: string, name: string, siblings: string[], column: string) {
  const similar = lookalike(name, siblings);
  if (!similar) return;
  runState(ctx).similarTo.set(key, similar);
  ctx.warn(column, `New ${what} "${name}" looks like "${similar}". If that's a typo, fix the file; if not, import as is.`);
}

// Where the row's step lives: the plan itself (Process, Idea) or the
// Strategy's stage (a Stage is a Process plan inside a milestone). With
// `create`, missing ones are made (and named in `created`); without, a
// missing one is a problem.
async function locate(row: ImportRow, ctx: ImportRunContext, create: boolean): Promise<Located> {
  const type = planTypeOf(row);
  const planName = textOf(row, "plan")!;
  const milestoneName = textOf(row, "milestone");
  const stageName = textOf(row, "stage");
  const created: string[] = [];
  const state = runState(ctx);
  if (type !== "strategy" && (milestoneName !== null || stageName !== null)) {
    throw new ImportRowError(`Only a Strategy has milestones and stages; leave them blank for a ${PLAN_TYPE_LABELS[type]}`, HEADER.milestone);
  }
  if (type === "strategy" && (milestoneName === null || stageName === null)) {
    throw new ImportRowError("A Strategy's steps live in a stage: fill in Milestone and Stage", milestoneName === null ? HEADER.milestone : HEADER.stage);
  }

  // Read fresh each time: an earlier row may have just created it.
  const plans = await query<{ id: number; name: string }>(
    `SELECT id, name FROM plans WHERE plan_type = $1 AND parent_milestone_id IS NULL`,
    [type]
  );
  const planMatches = plans.rows.filter((p) => sameName(p.name, planName));
  if (planMatches.length > 1) {
    throw new ImportRowError(`More than one ${PLAN_TYPE_LABELS[type]} is called "${planName}"; rename one first`, HEADER.plan);
  }
  let plan = planMatches[0] ? { id: planMatches[0].id, name: planMatches[0].name } : null;
  if (!plan) {
    if (!create) throw new ImportRowError(`There's no ${PLAN_TYPE_LABELS[type]} called "${planName}"`, HEADER.plan);
    const made = await createPlan({ planType: type, name: planName, description: "", startDate: null, projectId: null, createdBy: ctx.session.uid });
    plan = { id: made.id, name: made.name };
    state.created.add(`p-${plan.id}`);
    warnIfLookalike(ctx, `p-${plan.id}`, PLAN_TYPE_LABELS[type], planName, plans.rows.map((p) => p.name), HEADER.plan);
    created.push(`new ${PLAN_TYPE_LABELS[type]}`);
  }
  if (type !== "strategy") return { type, plan, milestone: null, stage: null, planId: plan.id, path: plan.name, created };

  const allMilestones = await listMilestonesForStrategy(plan.id);
  const milestoneMatches = allMilestones.filter((m) => sameName(m.name, milestoneName!));
  if (milestoneMatches.length > 1) throw new ImportRowError(`More than one milestone is called "${milestoneName}"`, HEADER.milestone);
  let milestone = milestoneMatches[0] ? { id: milestoneMatches[0].id, name: milestoneMatches[0].name } : null;
  if (!milestone) {
    if (!create) throw new ImportRowError(`"${plan.name}" has no milestone called "${milestoneName}"`, HEADER.milestone);
    const result = await createMilestone({
      strategyPlanId: plan.id,
      name: milestoneName!,
      description: "",
      startDate: null,
      prerequisiteMilestoneId: null,
      sortOrder: allMilestones.length,
    });
    if (!result.ok) throw new ImportRowError(result.error, HEADER.milestone);
    milestone = { id: result.milestone.id, name: result.milestone.name };
    state.created.add(`m-${milestone.id}`);
    warnIfLookalike(ctx, `m-${milestone.id}`, "milestone", milestoneName!, allMilestones.map((m) => m.name), HEADER.milestone);
    created.push("new milestone");
  }

  const allStages = await listStagesForMilestone(milestone.id);
  const stageMatches = allStages.filter((st) => sameName(st.name, stageName!));
  if (stageMatches.length > 1) throw new ImportRowError(`More than one stage is called "${stageName}"`, HEADER.stage);
  let stage = stageMatches[0] ? { id: stageMatches[0].id, name: stageMatches[0].name } : null;
  if (!stage) {
    if (!create) throw new ImportRowError(`"${milestone.name}" has no stage called "${stageName}"`, HEADER.stage);
    const result = await createStage({
      milestoneId: milestone.id,
      name: stageName!,
      description: "",
      startDate: null,
      prerequisiteStageId: null,
      createdBy: ctx.session.uid,
    });
    if (!result.ok) throw new ImportRowError(result.error, HEADER.stage);
    stage = { id: result.id, name: stageName! };
    state.created.add(`g-${stage.id}`);
    warnIfLookalike(ctx, `g-${stage.id}`, "stage", stageName!, allStages.map((st) => st.name), HEADER.stage);
    created.push("new stage");
  }
  return { type, plan, milestone, stage, planId: stage.id, path: `${plan.name} › ${milestone.name} › ${stage.name}`, created };
}

// Adds a step that went through to the preview's tree, under its plan,
// milestone and stage (made on first sight, in file order).
function recordStep(ctx: ImportRunContext, where: Located, step: PreviewStep) {
  const tree = runState(ctx).tree;
  let plan = tree.get(where.plan.id);
  if (!plan) {
    plan = { key: `p-${where.plan.id}`, planType: where.type, name: where.plan.name, milestones: new Map(), steps: [] };
    tree.set(where.plan.id, plan);
  }
  if (!where.milestone || !where.stage) {
    plan.steps.push(step);
    return;
  }
  let milestone = plan.milestones.get(where.milestone.id);
  if (!milestone) {
    milestone = { key: `m-${where.milestone.id}`, name: where.milestone.name, stages: new Map() };
    plan.milestones.set(where.milestone.id, milestone);
  }
  let stage = milestone.stages.get(where.stage.id);
  if (!stage) {
    stage = { key: `g-${where.stage.id}`, name: where.stage.name, steps: [] };
    milestone.stages.set(where.stage.id, stage);
  }
  stage.steps.push(step);
}

function previewStep(
  row: ImportRow,
  title: string,
  stepType: EventType,
  action: PreviewStep["action"],
  startAt: Date | string,
  endAt: Date | string | null,
  who: string
): PreviewStep {
  const due = stepType === "task" && endAt ? endAt : startAt;
  return { row: row.number, title, stepType, action, dueAt: new Date(due).toISOString(), who };
}

// The tree the preview draws (lib/imports/types.ts's ImportPreview): the
// plans, milestones and stages the file touched, each marked new or not.
function buildPreview(ctx: ImportRunContext): ImportPreview | null {
  const state = ctx.scratch.get("plans") as RunState | undefined;
  if (!state || state.tree.size === 0) return null;
  const flags = (key: string) => ({ isNew: state.created.has(key), similarTo: state.similarTo.get(key) ?? null });
  const plans: PreviewPlan[] = Array.from(state.tree.values()).map((p) => ({
    key: p.key,
    planType: p.planType,
    name: p.name,
    ...flags(p.key),
    steps: p.steps,
    milestones: Array.from(p.milestones.values()).map((m) => ({
      key: m.key,
      name: m.name,
      ...flags(m.key),
      stages: Array.from(m.stages.values()).map((g) => ({ key: g.key, name: g.name, ...flags(g.key), steps: g.steps })),
    })),
  }));
  return { kind: "plans", plans };
}

async function attendeeIdsOf(row: ImportRow, ctx: ImportRunContext): Promise<number[] | null> {
  const names = listOf(row, "attendees");
  if (names === null) return null;
  const ids: number[] = [];
  for (const n of names) ids.push(await userIdByUsername(ctx, n, HEADER.attendees));
  return Array.from(new Set(ids));
}

function peopleOf(e: Pick<EventRow, "type" | "attendees" | "assignee_id">): number[] {
  return e.type === "meeting" ? e.attendees.map((a) => a.id) : e.assignee_id !== null ? [e.assignee_id] : [];
}

async function addStep(row: ImportRow, ctx: ImportRunContext): Promise<AppliedRow> {
  const title = textOf(row, "title");
  const stepTypeLabel = textOf(row, "step_type");
  const start = textOf(row, "start");
  if (title === null) throw new ImportRowError("Step is required for a new step", HEADER.title);
  if (stepTypeLabel === null) throw new ImportRowError("Step type is required for a new step", HEADER.step_type);
  if (start === null) throw new ImportRowError("Start is required for a new step", HEADER.start);
  const stepType: EventType = stepTypeLabel === "Task" ? "task" : "meeting";
  if (stepType === "meeting" && textOf(row, "assignee") !== null) {
    throw new ImportRowError("A meeting step has attendees, not an assignee", HEADER.assignee);
  }
  if (stepType === "task" && listOf(row, "attendees") !== null) {
    throw new ImportRowError("A task step has an assignee, not attendees", HEADER.attendees);
  }
  const assignee = textOf(row, "assignee");
  const assigneeId = assignee !== null ? await userIdByUsername(ctx, assignee, HEADER.assignee) : null;
  const attendeeIds = (await attendeeIdsOf(row, ctx)) ?? [];
  const end = textOf(row, "end");

  const where = await locate(row, ctx, true);
  const result = await createStep({
    planId: where.planId,
    stepType,
    title,
    description: textOf(row, "description") ?? "",
    startAt: muscatCellToDate(start),
    endAt: end !== null ? muscatCellToDate(end) : null,
    assigneeId,
    attendeeIds,
    requiresDeliverable: booleanOf(row, "needs_deliverable") ?? false,
    deliverableDefs: [],
    prerequisiteStepIds: [],
    sortOrder: (await listStepsForPlan(where.planId)).length,
    createdBy: ctx.session.uid,
  });
  if (!result.ok) throw new ImportRowError(result.error);
  const event = await getEventById(result.step.event_id);
  if (event) for (const id of peopleOf(event)) ctx.notify(id, { event, change: "added" } satisfies ImportedEventNotice);
  recordStep(ctx, where, previewStep(row, title, stepType, "add", result.step.start_at, result.step.end_at, whoOf(result.step)));
  return { action: "add", label: `${where.path}: ${title}`, changes: where.created };
}

// "ali" for a task, "ali, sara" for a meeting: who the step is for.
function whoOf(s: { step_type: EventType; assignee_username: string | null; attendees: { username: string }[] }): string {
  return s.step_type === "task" ? s.assignee_username ?? "Unassigned" : s.attendees.map((a) => a.username).join(", ");
}

async function updateExistingStep(row: ImportRow, existing: StepRow, ctx: ImportRunContext): Promise<AppliedRow> {
  const where = await locate(row, ctx, false);
  if (where.planId !== existing.plan_id) throw new ImportRowError("A step can't be moved to another plan, milestone or stage by import", HEADER.plan);
  const stepTypeLabel = textOf(row, "step_type");
  if (stepTypeLabel !== null && stepTypeLabel !== TYPE_LABELS[existing.step_type]) {
    throw new ImportRowError(`This step is a ${existing.step_type}; its type can't be changed`, HEADER.step_type);
  }
  const type = existing.step_type;
  if (type === "meeting" && textOf(row, "assignee") !== null) throw new ImportRowError("A meeting step has attendees, not an assignee", HEADER.assignee);
  if (type === "task" && listOf(row, "attendees") !== null) throw new ImportRowError("A task step has an assignee, not attendees", HEADER.attendees);

  // A filled-in cell replaces the value; a blank one keeps it.
  const start = textOf(row, "start");
  const end = textOf(row, "end");
  const assignee = textOf(row, "assignee");
  const next = {
    title: textOf(row, "title") ?? existing.title,
    description: textOf(row, "description") ?? existing.description,
    startAt: start !== null ? muscatCellToDate(start) : new Date(existing.start_at),
    endAt: end !== null ? muscatCellToDate(end) : existing.end_at ? new Date(existing.end_at) : null,
    assigneeId: assignee !== null ? await userIdByUsername(ctx, assignee, HEADER.assignee) : existing.assignee_id,
    requiresDeliverable: booleanOf(row, "needs_deliverable") ?? existing.requires_deliverable,
  };
  const before = existing.attendees.map((a) => a.id).sort((a, b) => a - b);
  const attendeeIds = ((await attendeeIdsOf(row, ctx)) ?? before).slice().sort((a, b) => a - b);
  const attendeesChanged = attendeeIds.join(",") !== before.join(",");

  const changes: string[] = [];
  if (next.title !== existing.title) changes.push(HEADER.title);
  if (next.description !== existing.description) changes.push(HEADER.description);
  if (next.startAt.getTime() !== new Date(existing.start_at).getTime()) changes.push(HEADER.start);
  if ((next.endAt?.getTime() ?? null) !== (existing.end_at ? new Date(existing.end_at).getTime() : null)) changes.push(HEADER.end);
  if (next.assigneeId !== existing.assignee_id) changes.push(HEADER.assignee);
  if (attendeesChanged) changes.push(HEADER.attendees);
  if (next.requiresDeliverable !== existing.requires_deliverable) changes.push(HEADER.needs_deliverable);
  const label = `${where.path}: ${next.title}`;
  if (changes.length === 0) {
    recordStep(ctx, where, previewStep(row, existing.title, type, "unchanged", existing.start_at, existing.end_at, whoOf(existing)));
    return { action: "unchanged", label, changes };
  }

  const result = await updateStep(existing.id, {
    ...next,
    attendeeIds: attendeesChanged ? attendeeIds : undefined,
    actorUid: ctx.session.uid,
  });
  if (!result.ok) throw new ImportRowError(result.error);
  recordStep(ctx, where, previewStep(row, result.step.title, type, "update", result.step.start_at, result.step.end_at, whoOf(result.step)));
  const event = await getEventById(existing.event_id);
  if (event) {
    const was = new Set(peopleOf({ type, attendees: existing.attendees, assignee_id: existing.assignee_id }));
    const now = peopleOf(event);
    for (const id of now) ctx.notify(id, { event, change: was.has(id) ? "updated" : "added" } satisfies ImportedEventNotice);
    for (const id of was) if (!now.includes(id)) ctx.notify(id, { event, change: "removed" } satisfies ImportedEventNotice);
  }
  return { action: "update", label, changes };
}

export const plansImport: ImportDefinition = {
  catalog: {
    key: "plans",
    label: "Strategy, Process & Idea plans",
    group: "Strategy",
    description:
      "Adds plan steps, one row per step. A plan (and a Strategy's milestone and stage) named for the first time is created. Prerequisites are set on the plan page. Everyone on a step gets one summary email.",
    columns: COLUMNS,
    matchColumn: "step_id",
    updateNote:
      "A row with a Step ID updates that step (Download current records fills IDs in). Filled-in cells replace the current value; blank cells leave it as it is. A step can't move to another plan or change type.",
    canExport: true,
  },

  // Every Plans form is Admin-level only.
  async canRun(session) {
    return isAdminLevel(session.role);
  },

  async applyRow(row, ctx) {
    const stepId = numberOf(row, "step_id");
    if (stepId === null) return addStep(row, ctx);
    const existing = await getStepById(stepId);
    if (!existing) throw new ImportRowError(`There's no step with ID ${stepId}`, HEADER.step_id);
    if (!ctx.update) {
      throw new ImportRowError(
        `Step ID ${stepId} is an existing step. Turn on "Update existing records" to update it, or clear the ID to add a new one.`,
        HEADER.step_id
      );
    }
    return updateExistingStep(row, existing, ctx);
  },

  async afterCommit(ctx) {
    await Promise.all(
      Array.from(ctx.notifications.keys()).map(async (userId) => {
        const [email] = await getEmailsByIds([userId]);
        if (!email) return;
        const { subject, html } = importedEventsEmail(ctx.actor.username, ctx.notifications.get(userId) as ImportedEventNotice[]);
        await sendMail({ to: [email], subject, html }).catch((err) =>
          console.error(`plans import: summary email to user ${userId} failed`, err)
        );
      })
    );
  },

  // The plan graph the preview shows (0.5.20).
  previewOf: buildPreview,

  // Every step of every plan, in this template's columns (capped at one
  // file's row limit).
  async exportRows() {
    const rows: ReportRow[] = [];
    const push = (type: PlanType, plan: string, milestone: string | null, stage: string | null, s: StepRow) =>
      rows.push({
        step_id: s.id,
        plan_type: PLAN_TYPE_LABELS[type],
        plan,
        milestone,
        stage,
        title: s.title,
        step_type: TYPE_LABELS[s.step_type],
        start: toMuscatCell(new Date(s.start_at)),
        end: s.end_at ? toMuscatCell(new Date(s.end_at)) : null,
        description: s.description,
        assignee: s.assignee_username,
        attendees: s.attendees.map((a) => a.username).join(";"),
        needs_deliverable: s.requires_deliverable ? "yes" : "no",
      });
    for (const type of PLAN_TYPES) {
      for (const plan of (await listPlans(type)).filter((p) => p.parent_milestone_id === null)) {
        if (type !== "strategy") {
          for (const s of await listStepsForPlan(plan.id)) push(type, plan.name, null, null, s);
          continue;
        }
        for (const m of await listMilestonesForStrategy(plan.id)) {
          for (const st of await listStagesForMilestone(m.id)) {
            for (const s of await listStepsForPlan(st.id)) push(type, plan.name, m.name, st.name, s);
          }
        }
      }
      if (rows.length >= IMPORT_MAX_ROWS) break;
    }
    return rows.slice(0, IMPORT_MAX_ROWS);
  },
};
