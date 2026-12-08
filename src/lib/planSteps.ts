import { query, withTransaction } from "@/lib/db";
import { setAttendees, updateEvent, validateEventTiming, type EventAttendee, type EventType } from "@/lib/events";
import { getFloorForSteps } from "@/lib/planStartRules";
import { startBeforeFloorMessage } from "@/lib/planTiming";
import { toMuscatDateInput } from "@/lib/time";
import { prerequisitesSatisfied, type StepStatus } from "@/lib/planDisplay";
import { initialItemStatus } from "@/lib/itemStatus";
import {
  addDeliverableDefs,
  deliverableBlobUrlsForEvents,
  deliverableDefsJson,
  isDeliverableGateSatisfied,
  type DeliverableDefRow,
  type DeliverableKind,
} from "@/lib/planDeliverables";
import { minutesOfMeetingJson, type MinutesOfMeetingRow } from "@/lib/planMinutesOfMeeting";
import { getMilestoneProgress } from "@/lib/planProgress";
import { goneMessage } from "@/lib/notFound";
import { deleteStoredFile } from "@/lib/privateBlob";

export type StepRow = {
  id: number;
  plan_id: number;
  event_id: number;
  step_type: EventType;
  // The backing event's status (0.4.73 — one list for every calendar item
  // and step, lib/itemStatus.ts; steps.status is no longer used). Likewise
  // completed_at/by are the event's.
  status: StepStatus;
  requires_deliverable: boolean;
  sort_order: number;
  completed_at: Date | null;
  completed_by: number | null;
  completed_by_username: string | null;
  overdue_reminder_sent_at: Date | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  updated_at: Date;
  // Joined from the backing `events` row — the single source of truth for
  // a step's title/description/timing/assignee/status (see steps' schema
  // comment in db/schema.sql). The description took over the step's own
  // notes in 0.4.76.
  title: string;
  description: string;
  start_at: Date;
  end_at: Date | null;
  // A Task step has an assignee; a Meeting step has attendees instead
  // (assignee_id is always null for a meeting — see createStep). Attendees
  // are the backing event's own event_attendees rows, the same ones
  // Calendar shows on the meeting.
  assignee_id: number | null;
  assignee_username: string | null;
  attendees: EventAttendee[];
  prerequisite_step_ids: number[];
  // Phase 2: aggregated inline (same nested json_agg pattern events'
  // attendees already uses) rather than fetched separately — see
  // lib/planDeliverables.ts / lib/planMinutesOfMeeting.ts for the shapes.
  deliverable_defs: DeliverableDefRow[];
  minutes_of_meeting: MinutesOfMeetingRow | null;
};

const STEP_SELECT = `
  SELECT s.id, s.plan_id, s.event_id, s.step_type, e.status, e.requires_deliverable,
         s.sort_order, e.completed_at, e.completed_by, cu.username AS completed_by_username,
         s.overdue_reminder_sent_at, s.created_by, su.username AS created_by_username,
         s.created_at, s.updated_at,
         e.title, e.description, e.start_at, e.end_at,
         e.assignee_id, au.username AS assignee_username,
         COALESCE(
           (SELECT json_agg(json_build_object('id', ea.user_id, 'username', eu.username) ORDER BY eu.username)
            FROM event_attendees ea JOIN users eu ON eu.id = ea.user_id
            WHERE ea.event_id = e.id),
           '[]'
         ) AS attendees,
         COALESCE(
           (SELECT json_agg(sp.prerequisite_step_id ORDER BY sp.prerequisite_step_id)
            FROM step_prerequisites sp WHERE sp.step_id = s.id),
           '[]'
         ) AS prerequisite_step_ids,
         ${deliverableDefsJson("s.event_id")} AS deliverable_defs,
         ${minutesOfMeetingJson("s.event_id")} AS minutes_of_meeting
  FROM steps s
  JOIN events e ON e.id = s.event_id
  LEFT JOIN users cu ON cu.id = e.completed_by
  LEFT JOIN users su ON su.id = s.created_by
  LEFT JOIN users au ON au.id = e.assignee_id
`;

export async function listStepsForPlan(planId: number): Promise<StepRow[]> {
  const res = await query<StepRow>(
    `${STEP_SELECT} WHERE s.plan_id = $1 ORDER BY s.sort_order ASC, s.created_at ASC`,
    [planId]
  );
  return res.rows;
}

export async function getStepById(id: number): Promise<StepRow | null> {
  const res = await query<StepRow>(`${STEP_SELECT} WHERE s.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// What a Strategy step's reminder email needs (lib/planEmailTemplates.ts),
// including `plan_name`. Built by the one reminder sweep for every
// meeting/task (lib/itemReminders.ts, 0.4.75) when the item is a step.
export type StepReminder = {
  id: number;
  title: string;
  description: string;
  step_type: EventType;
  start_at: Date;
  end_at: Date | null;
  // A task's reminder goes to its assignee, a meeting's to its attendees.
  assignee_id: number | null;
  attendee_ids: number[];
  plan_name: string;
};
export type OverdueStepReminder = StepReminder;
export type UpcomingStepReminder = StepReminder;

// Plan authoring (steps included) is Admin-level-only end to end (see
// docs/erp-v3-roadmap.md / the plans API routes), so — unlike Calendar's
// own resolveTaskAssignment in lib/events.ts, which restricts a plain
// "user" to self-assigning — a step's author can assign a task step to
// anyone. A MEETING step has attendees instead of an assignee (0.2.6): its
// backing event's assignee_id stays null and its people live in
// event_attendees, same as a Calendar meeting. TaskStatus on the backing
// event is only meaningful for step_type='task' (mirrors how standalone
// Calendar meetings already always carry an unused 'backlog' status).
//
// Start-date hierarchy (Strategy <= Milestone <= Stage <= step): a step
// can't be dated before the start of the plan/Stage it lives in (nor its
// Milestone/Strategy) — see lib/planStartRules.ts.
async function validateStepStart(planId: number, startAt: Date): Promise<string | null> {
  const floor = await getFloorForSteps(planId);
  if (floor && toMuscatDateInput(startAt) < floor.date) return startBeforeFloorMessage("A step", floor);
  return null;
}

// "Both required" (roadmap, 2026-09-18): a step needs someone accountable —
// an assignee for a task, at least one attendee for a meeting — so its
// reminders always have somewhere to go.
function requirePeopleError(stepType: EventType, assigneeId: number | null, attendeeCount: number): string | null {
  if (stepType === "task" && assigneeId === null) return "A task step needs an assignee";
  if (stepType === "meeting" && attendeeCount === 0) return "A meeting step needs at least one attendee";
  return null;
}

async function validateAttendeeIds(ids: number[]): Promise<string | null> {
  if (ids.length === 0) return null;
  const res = await query<{ id: number }>(`SELECT id FROM users WHERE id = ANY($1::int[])`, [ids]);
  return res.rows.length === ids.length ? null : "One or more attendees don't exist";
}

export async function createStep(input: {
  planId: number;
  stepType: EventType;
  title: string;
  description: string;
  startAt: Date;
  endAt: Date | null;
  assigneeId: number | null; // ignored for a meeting
  attendeeIds: number[]; // ignored for a task
  requiresDeliverable: boolean;
  deliverableDefs: { kind: DeliverableKind; label: string }[];
  prerequisiteStepIds: number[];
  sortOrder: number;
  createdBy: number;
}): Promise<{ ok: true; step: StepRow } | { ok: false; error: string }> {
  const isMeeting = input.stepType === "meeting";
  const assigneeId = isMeeting ? null : input.assigneeId;
  const attendeeIds = isMeeting ? Array.from(new Set(input.attendeeIds)) : [];

  const peopleError = requirePeopleError(input.stepType, assigneeId, attendeeIds.length);
  if (peopleError) return { ok: false, error: peopleError };
  const startError = await validateStepStart(input.planId, input.startAt);
  if (startError) return { ok: false, error: startError };
  const attendeeError = await validateAttendeeIds(attendeeIds);
  if (attendeeError) return { ok: false, error: attendeeError };

  const timingError = validateEventTiming({
    type: input.stepType,
    isTentative: false,
    startAt: input.startAt,
    endAt: input.endAt,
  });
  if (timingError) return { ok: false, error: timingError };

  if (input.prerequisiteStepIds.length > 0) {
    const res = await query<{ id: number }>(
      `SELECT id FROM steps WHERE id = ANY($1::int[]) AND plan_id = $2`,
      [Array.from(new Set(input.prerequisiteStepIds)), input.planId]
    );
    if (res.rows.length !== new Set(input.prerequisiteStepIds).size) {
      return { ok: false, error: "A prerequisite must be another step in the same plan" };
    }
  }

  const eventStatus = initialItemStatus(input.stepType, assigneeId);

  const stepId = await withTransaction(async (client) => {
    const eventRes = await client.query<{ id: number }>(
      `INSERT INTO events (title, description, type, is_tentative, start_at, end_at, created_by, assignee_id, status, requires_deliverable)
       VALUES ($1, $9, $2, false, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [input.title, input.stepType, input.startAt, input.endAt, input.createdBy, assigneeId, eventStatus, input.requiresDeliverable, input.description]
    );
    const eventId = eventRes.rows[0].id;

    if (attendeeIds.length > 0) {
      const values = attendeeIds.map((_, i) => `($1, $${i + 2})`).join(", ");
      await client.query(`INSERT INTO event_attendees (event_id, user_id) VALUES ${values}`, [eventId, ...attendeeIds]);
    }

    const stepRes = await client.query<{ id: number }>(
      `INSERT INTO steps (plan_id, event_id, step_type, sort_order, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.planId, eventId, input.stepType, input.sortOrder, input.createdBy]
    );
    const newStepId = stepRes.rows[0].id;

    const uniquePrereqIds = Array.from(new Set(input.prerequisiteStepIds));
    if (uniquePrereqIds.length > 0) {
      const values = uniquePrereqIds.map((_, i) => `($1, $${i + 2})`).join(", ");
      await client.query(
        `INSERT INTO step_prerequisites (step_id, prerequisite_step_id) VALUES ${values}`,
        [newStepId, ...uniquePrereqIds]
      );
    }

    await addDeliverableDefs(eventId, input.deliverableDefs, client);

    return newStepId;
  });

  const created = await getStepById(stepId);
  if (!created) throw new Error("Failed to load created step");
  return { ok: true, step: created };
}

export async function updateStep(
  id: number,
  input: {
    title: string;
    description: string;
    startAt: Date;
    endAt: Date | null;
    assigneeId: number | null; // ignored for a meeting
    attendeeIds?: number[]; // meeting only; undefined leaves attendees untouched
    requiresDeliverable: boolean;
    // Existing deliverable defs are managed via their own
    // /api/plans/steps/[id]/deliverables/** routes, not here — this only
    // ever appends brand-new ones (matches how the edit form only offers
    // "add another placeholder," never editing/reordering existing ones).
    newDeliverableDefs?: { kind: DeliverableKind; label: string }[];
    actorUid: number;
    // A status picked in the shared form (0.4.76) — the route has already
    // run checkStatusChange on it. Undefined leaves it alone.
    status?: StepStatus;
  }
): Promise<{ ok: true; step: StepRow } | { ok: false; error: string }> {
  const existing = await getStepById(id);
  if (!existing) return { ok: false, error: goneMessage("step") };

  const isMeeting = existing.step_type === "meeting";
  const assigneeId = isMeeting ? null : input.assigneeId;
  const attendeeIds = isMeeting && input.attendeeIds ? Array.from(new Set(input.attendeeIds)) : null;

  // A meeting's attendees may be left untouched (undefined) — then the
  // existing ones count.
  const peopleError = requirePeopleError(
    existing.step_type,
    assigneeId,
    attendeeIds ? attendeeIds.length : existing.attendees.length
  );
  if (peopleError) return { ok: false, error: peopleError };

  // Only re-checked when the date actually moves — a step scheduled before
  // this rule existed can still have its notes/title/etc. edited in place.
  if (toMuscatDateInput(input.startAt) !== toMuscatDateInput(existing.start_at)) {
    const startError = await validateStepStart(existing.plan_id, input.startAt);
    if (startError) return { ok: false, error: startError };
  }
  if (attendeeIds) {
    const attendeeError = await validateAttendeeIds(attendeeIds);
    if (attendeeError) return { ok: false, error: attendeeError };
  }

  const timingError = validateEventTiming({
    type: existing.step_type,
    isTentative: false,
    startAt: input.startAt,
    endAt: input.endAt,
  });
  if (timingError) return { ok: false, error: timingError };

  // Editing a step leaves its status alone — that changes only through
  // the status route (who may set what: lib/itemStatus.ts), except that a
  // task in Backlog that now has an assignee moves to Pending, as before.
  const eventStatus: StepStatus =
    input.status ??
    (existing.status === "backlog" && existing.step_type === "task" && assigneeId !== null ? "pending" : existing.status);

  await updateEvent(existing.event_id, {
    title: input.title,
    description: input.description,
    type: existing.step_type,
    isTentative: false,
    startAt: input.startAt,
    endAt: input.endAt,
    assigneeId,
    status: eventStatus,
    actorUid: input.actorUid,
  });
  if (attendeeIds) await setAttendees(existing.event_id, attendeeIds);

  // Reminder state lives on the event (0.4.75) — updateEvent above already
  // cleared it if the date moved, so a rescheduled step is reminded again.
  await query(`UPDATE steps SET updated_at = now() WHERE id = $1`, [id]);
  // "Requires a deliverable" lives on the event since 0.4.74, like its defs.
  await query(`UPDATE events SET requires_deliverable = $1 WHERE id = $2`, [input.requiresDeliverable, existing.event_id]);
  await addDeliverableDefs(existing.event_id, input.newDeliverableDefs ?? []);

  const updated = await getStepById(id);
  if (!updated) throw new Error("Failed to load updated step");
  return { ok: true, step: updated };
}

// Deletes the step's backing event, which cascades to delete the step row
// itself (steps.event_id ON DELETE CASCADE) — there is intentionally no
// separate "delete the step row" path, since a step with no Calendar
// entry would contradict "they're the same record." Also cleans up any
// deliverable files uploaded under this step (best-effort, after the DB
// delete — see lib/planDeliverables.ts's deleteDeliverableDef for the
// same reasoning), since the cascade only reaches DB rows, not Blob
// storage.
//
// The addresses come straight from the table, read before the delete
// (0.5.37): the step's own deliverable_defs JSON no longer carries them
// (always "", so they never reach the browser — see deliverableDefsJson).
export async function deleteStep(id: number): Promise<void> {
  const step = await getStepById(id);
  if (!step) return;
  const blobUrls = await deliverableBlobUrlsForEvents([step.event_id]);
  await query(`DELETE FROM events WHERE id = $1`, [step.event_id]);
  await Promise.all(blobUrls.map((url) => deleteStoredFile(url)));
}

// BFS over the prerequisite graph: does `fromStepId` already (transitively)
// depend on `targetStepId`? Used to reject an edge that would close a
// cycle before it's ever written.
async function dependsOn(fromStepId: number, targetStepId: number): Promise<boolean> {
  const visited = new Set<number>([fromStepId]);
  let frontier = [fromStepId];
  while (frontier.length > 0) {
    const res = await query<{ prerequisite_step_id: number }>(
      `SELECT DISTINCT prerequisite_step_id FROM step_prerequisites WHERE step_id = ANY($1::int[])`,
      [frontier]
    );
    const next: number[] = [];
    for (const row of res.rows) {
      if (row.prerequisite_step_id === targetStepId) return true;
      if (!visited.has(row.prerequisite_step_id)) {
        visited.add(row.prerequisite_step_id);
        next.push(row.prerequisite_step_id);
      }
    }
    frontier = next;
  }
  return false;
}

// Replaces a step's full prerequisite list — confirmed 2026-09-18: "a real
// graph, not a strict chain," so a step can have more than one.
// The checks alone (0.4.64): PUT /api/plans/steps/[id] runs this *before*
// saving the step's other fields — it used to save them first and only then
// reject a bad prerequisite, so the user saw an error for an edit that had
// in fact half-landed.
export async function checkStepPrerequisites(
  stepId: number,
  planId: number,
  prerequisiteStepIds: number[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const uniqueIds = Array.from(new Set(prerequisiteStepIds));
  if (uniqueIds.includes(stepId)) {
    return { ok: false, error: "A step can't be its own prerequisite" };
  }
  if (uniqueIds.length > 0) {
    const res = await query<{ id: number }>(
      `SELECT id FROM steps WHERE id = ANY($1::int[]) AND plan_id = $2`,
      [uniqueIds, planId]
    );
    if (res.rows.length !== uniqueIds.length) {
      return { ok: false, error: "A prerequisite must be another step in the same plan" };
    }
    for (const prereqId of uniqueIds) {
      if (await dependsOn(prereqId, stepId)) {
        return { ok: false, error: "That prerequisite would create a circular dependency" };
      }
    }
  }
  return { ok: true };
}

export async function setStepPrerequisites(
  stepId: number,
  planId: number,
  prerequisiteStepIds: number[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const checked = await checkStepPrerequisites(stepId, planId, prerequisiteStepIds);
  if (!checked.ok) return checked;
  const uniqueIds = Array.from(new Set(prerequisiteStepIds));
  // Delete + re-insert in one transaction (0.4.64, v5 "Half-done and
  // double-run writes" item 10): a failing insert used to leave the step
  // with no prerequisites at all.
  await withTransaction(async (client) => {
    await client.query(`DELETE FROM step_prerequisites WHERE step_id = $1`, [stepId]);
    if (uniqueIds.length > 0) {
      const values = uniqueIds.map((_, i) => `($1, $${i + 2})`).join(", ");
      await client.query(`INSERT INTO step_prerequisites (step_id, prerequisite_step_id) VALUES ${values}`, [
        stepId,
        ...uniqueIds,
      ]);
    }
  });
  return { ok: true };
}

export type StepDoneCheckResult =
  | { ok: true }
  | { ok: false; reason: "prerequisite_unmet" | "deliverable_incomplete" | "milestone_prerequisite_unmet" };

// A Stage's own Milestone can carry a prerequisite Milestone (Phase 3) —
// attempting to mark ANY step inside a Milestone B's Stage as done is
// rejected while B has an unmet prerequisite Milestone (confirmed
// 2026-09-18), enforced live via the prerequisite's own rollup progress
// rather than a stored flag. Not a Stage (parent_milestone_id null, i.e.
// every Phase 1/2 plan) or a Milestone with no prerequisite set both pass
// trivially — this only ever fires once Phase 3's Strategy/Milestone
// structure is actually in use.
async function isMilestonePrerequisiteSatisfied(planId: number): Promise<boolean> {
  const planRes = await query<{ parent_milestone_id: number | null }>(
    `SELECT parent_milestone_id FROM plans WHERE id = $1`,
    [planId]
  );
  const parentMilestoneId = planRes.rows[0]?.parent_milestone_id ?? null;
  if (parentMilestoneId === null) return true;

  const msRes = await query<{ prerequisite_milestone_id: number | null }>(
    `SELECT prerequisite_milestone_id FROM milestones WHERE id = $1`,
    [parentMilestoneId]
  );
  const prerequisiteMilestoneId = msRes.rows[0]?.prerequisite_milestone_id ?? null;
  if (prerequisiteMilestoneId === null) return true;

  const progress = await getMilestoneProgress(prerequisiteMilestoneId);
  return progress.progress >= 100;
}

export async function checkCanMarkStepDone(step: StepRow): Promise<StepDoneCheckResult> {
  if (step.prerequisite_step_ids.length > 0) {
    const res = await query<{ status: StepStatus }>(
      `SELECT e.status FROM steps s JOIN events e ON e.id = s.event_id WHERE s.id = ANY($1::int[])`,
      [step.prerequisite_step_ids]
    );
    if (!prerequisitesSatisfied(res.rows)) {
      return { ok: false, reason: "prerequisite_unmet" };
    }
  }
  if (!(await isMilestonePrerequisiteSatisfied(step.plan_id))) {
    return { ok: false, reason: "milestone_prerequisite_unmet" };
  }
  // The same deliverable rule as a plain Calendar item (lib/planDeliverablesDisplay.ts).
  if (!isDeliverableGateSatisfied({ ...step, type: step.step_type })) {
    return { ok: false, reason: "deliverable_incomplete" };
  }
  return { ok: true };
}

// The step behind a calendar event, if it is one — a status change made
// from the calendar still has to pass the step's Done gate.
export async function getStepByEventId(eventId: number): Promise<StepRow | null> {
  const res = await query<StepRow>(`${STEP_SELECT} WHERE s.event_id = $1`, [eventId]);
  return res.rows[0] ?? null;
}
