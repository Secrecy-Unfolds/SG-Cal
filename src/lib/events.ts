import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import type { UserRole } from "@/lib/users";
import type { EventWorkView, TaskStatus } from "@/lib/eventDisplay";
import {
  addDeliverableDefs,
  deliverableBlobUrlsForEvents,
  deliverableDefsJson,
  type DeliverableKind,
} from "@/lib/planDeliverables";
import { minutesOfMeetingJson } from "@/lib/planMinutesOfMeeting";
import { deleteStoredFile } from "@/lib/privateBlob";

export type EventType = "meeting" | "task";

export function isEventType(value: unknown): value is EventType {
  return value === "meeting" || value === "task";
}

// Single source of truth lives in eventDisplay.ts (client-safe — no server-only
// imports), so client components can use it directly without pulling in `pg`.
export type { TaskStatus } from "@/lib/eventDisplay";
export { TASK_STATUSES, TASK_STATUS_LABELS, isTaskStatus } from "@/lib/eventDisplay";

export type EventAttendee = { id: number; username: string };

export type EventRow = {
  id: number;
  title: string;
  description: string;
  type: EventType;
  is_tentative: boolean;
  start_at: Date;
  end_at: Date | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
  assignee_id: number | null;
  assignee_username: string | null;
  status: TaskStatus;
  attendees: EventAttendee[];
  // Done waits for the deliverables (a task) or the minutes (a meeting) —
  // 0.4.74, was a Strategy-step-only setting.
  requires_deliverable: boolean;
};

const SELECT_BASE = `
  SELECT e.id, e.title, e.description, e.type, e.is_tentative, e.start_at, e.end_at, e.created_by,
         u.username AS created_by_username, e.created_at,
         e.assignee_id, au.username AS assignee_username, e.status, e.requires_deliverable,
         COALESCE(
           (SELECT json_agg(json_build_object('id', ea.user_id, 'username', eu.username) ORDER BY eu.username)
            FROM event_attendees ea JOIN users eu ON eu.id = ea.user_id
            WHERE ea.event_id = e.id),
           '[]'
         ) AS attendees
  FROM events e
  LEFT JOIN users u ON u.id = e.created_by
  LEFT JOIN users au ON au.id = e.assignee_id
`;

// Fixed events match if their start falls in [start, end); tentative (date-range)
// meetings match if their range overlaps [start, end) at all, so they show up
// on every day they might happen, not just their range's first day.
export async function listEventsBetween(start: Date, end: Date): Promise<EventRow[]> {
  const res = await query<EventRow>(
    `${SELECT_BASE}
     WHERE (e.is_tentative = false AND e.start_at >= $1 AND e.start_at < $2)
        OR (e.is_tentative = true AND e.start_at < $2 AND e.end_at >= $1)
     ORDER BY e.start_at ASC`,
    [start, end]
  );
  return res.rows;
}

// Hierarchical visibility for a plain (non-admin-level) viewer: they see an
// event if they're its assignee (task) or an attendee (meeting), or if the
// assignee/an attendee is one of their subordinates. No creator carve-out —
// matches listEventsForRecipient's existing precedent. Admin-level bypasses
// this entirely; the caller (GET /api/events) checks that, not this function.
export function isEventVisibleToViewer(
  event: Pick<EventRow, "type" | "assignee_id" | "attendees">,
  viewerId: number,
  subordinateIds: ReadonlySet<number>
): boolean {
  const isSelfOrSubordinate = (id: number) => id === viewerId || subordinateIds.has(id);
  if (event.type === "meeting") {
    return event.attendees.some((a) => isSelfOrSubordinate(a.id));
  }
  return event.assignee_id !== null && isSelfOrSubordinate(event.assignee_id);
}

// Shared validation for POST (create) and PUT (update): only meetings can be
// tentative/date-range, tentative ones need a range end, and fixed tasks
// still need a due time for the 3-hours-before reminder.
export function validateEventTiming(input: {
  type: EventType;
  isTentative: boolean;
  startAt: Date;
  endAt: Date | null;
}): string | null {
  if (input.isTentative && input.type !== "meeting") {
    return "Only meetings can be tentative/date-range";
  }
  if (input.isTentative) {
    if (!input.endAt) return "Tentative meetings need a range end date";
    if (input.endAt.getTime() < input.startAt.getTime()) {
      return "Range end must be on or after the start date";
    }
    return null;
  }
  if (input.type === "task" && !input.endAt) {
    return "Tasks need a due/end time so the 3-hours-before reminder can fire";
  }
  return null;
}

export type TaskAssignmentResult =
  | { ok: true; assigneeId: number | null }
  | { ok: false; error: string; httpStatus: number };

// Resolves + validates who a task is assigned to, given who's asking:
// - Meetings never have an assignee.
// - A "user" can only assign to themselves (or leave unassigned).
// - Admin-level (admin/super_admin) can assign to anyone that exists.
// Status is separate since 0.4.73 — who may set which status is
// statusChoicesFor (lib/itemStatus.ts), checked by checkStatusChange
// (lib/itemStatusServer.ts); Calendar's old "only Admin can close" became
// "only someone above the assignee, or an Admin, can finish a task".
export async function resolveTaskAssignment(input: {
  type: EventType;
  actorUid: number;
  actorRole: UserRole;
  requestedAssigneeId: number | null;
}): Promise<TaskAssignmentResult> {
  if (input.type !== "task") {
    return { ok: true, assigneeId: null };
  }

  const assigneeId = input.requestedAssigneeId;

  if (assigneeId !== null) {
    if (input.actorRole === "user" && assigneeId !== input.actorUid) {
      return { ok: false, error: "Users can only assign tasks to themselves", httpStatus: 403 };
    }
    const exists = await query<{ id: number }>("SELECT id FROM users WHERE id = $1", [assigneeId]);
    if (exists.rows.length === 0) {
      return { ok: false, error: "Assignee not found", httpStatus: 400 };
    }
  }

  return { ok: true, assigneeId };
}

// When an item became Done, and by whom (0.4.73 — was steps.completed_at/
// completed_by). Kept while it stays Done, cleared when it leaves Done.
// In an UPDATE, `status`/`completed_*` on the right are the row's old
// values. $S is the new status, $A the actor.
function completedColumns(s: string, a: string): string {
  // Completed = a task's Done or a meeting's Attended (0.5.0).
  return `completed_at = CASE WHEN ${s} IN ('done', 'attended') THEN (CASE WHEN status IN ('done', 'attended') THEN completed_at ELSE now() END) ELSE NULL END,
          completed_by = CASE WHEN ${s} IN ('done', 'attended') THEN (CASE WHEN status IN ('done', 'attended') THEN completed_by ELSE ${a}::integer END) ELSE NULL END`;
}

// When the assignee handed it in (0.4.77): set on entering Review Needed,
// kept when it's then finished, cleared if it goes back to an earlier
// status (sent back) — so a resubmission counts from the new hand-in. The
// HR discipline KPI times on-time delivery by it (lib/disciplineKpi.ts).
function reviewColumn(s: string): string {
  return `review_requested_at = CASE
            WHEN ${s} = 'review_needed' THEN (CASE WHEN status = 'review_needed' THEN review_requested_at ELSE now() END)
            WHEN ${s} IN ('done', 'skipped', 'na') THEN review_requested_at
            ELSE NULL END`;
}

// A status-only change (PATCH /api/events/[id]/status and the plan step
// status route) — the caller has already run checkStatusChange.
export async function setEventStatus(id: number, status: TaskStatus, actorUid: number): Promise<boolean> {
  const res = await query(`UPDATE events SET status = $1::text, ${completedColumns("$1::text", "$2")}, ${reviewColumn("$1::text")} WHERE id = $3`, [
    status,
    actorUid,
    id,
  ]);
  return (res.rowCount ?? 0) > 0;
}

// Meetings stay open to everyone to edit. A task can only be edited/deleted
// by admin-level or its assignee — an unassigned (backlog) task is fair
// game for anyone, since nobody owns it yet.
export function canEditTask(
  actor: { uid: number; role: UserRole },
  existing: Pick<EventRow, "type" | "assignee_id">
): boolean {
  if (existing.type !== "task") return true;
  if (actor.role !== "user") return true;
  return existing.assignee_id === null || existing.assignee_id === actor.uid;
}

// Unlike general meeting edit rights (open to everyone above), only a
// meeting's creator or an Admin-level user can change who's invited.
export function canManageAttendees(
  actor: { uid: number; role: UserRole },
  existing: Pick<EventRow, "created_by">
): boolean {
  return actor.role !== "user" || actor.uid === existing.created_by;
}

export async function getEventById(id: number): Promise<EventRow | null> {
  const res = await query<EventRow>(`${SELECT_BASE} WHERE e.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createEvent(input: {
  title: string;
  description: string;
  type: EventType;
  isTentative: boolean;
  startAt: Date;
  endAt: Date | null;
  createdBy: number;
  assigneeId: number | null;
  status: TaskStatus;
  // 0.4.70: a meeting's attendees, saved in the same transaction as the
  // event (before, a separate setAttendees() call after it).
  attendeeIds?: number[];
  // 0.4.70: the new-event form's save key (see db/schema.sql). A save that
  // arrives with a key already used by the same creator *updates that event*
  // instead of inserting a second one — so a retry after a timeout, a
  // dropped connection or a double click points at the same meeting.
  clientKey?: string | null;
  // 0.4.74: Done waits for these (a task's deliverables / a meeting's minutes).
  requiresDeliverable?: boolean;
  deliverableDefs?: { kind: DeliverableKind; label: string }[];
}): Promise<CreateEventResult | null> {
  const attendeeIds = input.type === "meeting" ? Array.from(new Set(input.attendeeIds ?? [])) : [];
  const outcome = await withTransaction(async (client) => {
    // ON CONFLICT … WHERE: only the event's own creator can land on it (a
    // key is an unguessable random string, but don't rely on that alone).
    // Changed times reset their reminder flags, as updateEvent() does.
    // `xmax = 0` is true for a freshly inserted row, false for an updated one.
    const res = await client.query<{ id: number; created: boolean }>(
      `INSERT INTO events (title, description, type, is_tentative, start_at, end_at, created_by, assignee_id, status, client_key,
                           completed_at, completed_by, requires_deliverable, review_requested_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text, $10,
               CASE WHEN $9::text IN ('done', 'attended') THEN now() END,
               CASE WHEN $9::text IN ('done', 'attended') THEN $7::integer END, $11,
               CASE WHEN $9::text = 'review_needed' THEN now() END)
       ON CONFLICT (client_key) WHERE client_key IS NOT NULL DO UPDATE SET
         title = EXCLUDED.title, description = EXCLUDED.description, type = EXCLUDED.type,
         is_tentative = EXCLUDED.is_tentative, start_at = EXCLUDED.start_at, end_at = EXCLUDED.end_at,
         assignee_id = EXCLUDED.assignee_id, status = EXCLUDED.status, requires_deliverable = EXCLUDED.requires_deliverable,
         completed_at = CASE WHEN EXCLUDED.status IN ('done', 'attended') THEN COALESCE(events.completed_at, now()) ELSE NULL END,
         completed_by = CASE WHEN EXCLUDED.status IN ('done', 'attended') THEN COALESCE(events.completed_by, EXCLUDED.created_by) ELSE NULL END,
         review_requested_at = CASE
           WHEN EXCLUDED.status = 'review_needed' THEN COALESCE(events.review_requested_at, now())
           WHEN EXCLUDED.status IN ('done', 'skipped', 'na') THEN events.review_requested_at
           ELSE NULL END,
         start_reminder_sent_at = CASE WHEN events.start_at IS DISTINCT FROM EXCLUDED.start_at THEN NULL ELSE events.start_reminder_sent_at END,
         end_reminder_sent_at = CASE WHEN events.end_at IS DISTINCT FROM EXCLUDED.end_at THEN NULL ELSE events.end_reminder_sent_at END,
         overdue_reminder_sent_at = CASE WHEN events.start_at IS DISTINCT FROM EXCLUDED.start_at OR events.end_at IS DISTINCT FROM EXCLUDED.end_at
                                         THEN NULL ELSE events.overdue_reminder_sent_at END
       WHERE events.created_by = EXCLUDED.created_by
       RETURNING id, (xmax = 0) AS created`,
      [
        input.title,
        input.description,
        input.type,
        input.isTentative,
        input.startAt,
        input.endAt,
        input.createdBy,
        input.assigneeId,
        input.status,
        input.clientKey ?? null,
        input.requiresDeliverable ?? false,
      ]
    );
    const row = res.rows[0];
    if (!row) return null; // the key belongs to someone else's event
    let previousAttendeeIds: number[] | null = null;
    if (!row.created) {
      const prev = await client.query<{ user_id: number }>(`SELECT user_id FROM event_attendees WHERE event_id = $1`, [row.id]);
      previousAttendeeIds = prev.rows.map((r) => r.user_id);
    }
    if (input.type === "meeting" || !row.created) {
      await replaceAttendees(client, row.id, attendeeIds);
    }
    // A retry already has the first attempt's placeholders.
    if (row.created) await addDeliverableDefs(row.id, input.deliverableDefs ?? [], client);
    return { id: row.id, created: row.created, previousAttendeeIds };
  });
  if (!outcome) return null;
  const event = await getEventById(outcome.id);
  if (!event) throw new Error("Failed to load created event");
  return { event, created: outcome.created, previousAttendeeIds: outcome.previousAttendeeIds };
}

// created: a new event was inserted. false: this save matched an event
// already created with the same save key (a retry) and updated it —
// previousAttendeeIds are its attendees from before this save, so the
// caller can email only the people the retry added.
export type CreateEventResult = {
  event: EventRow;
  created: boolean;
  previousAttendeeIds: number[] | null;
};

export async function updateEvent(
  id: number,
  input: {
    title: string;
    description: string;
    type: EventType;
    isTentative: boolean;
    startAt: Date;
    endAt: Date | null;
    assigneeId: number | null;
    status: TaskStatus;
    // Who's saving — recorded as completed_by when this save makes it Done.
    actorUid: number;
    // Left as it is when undefined (0.4.74).
    requiresDeliverable?: boolean;
  }
): Promise<EventRow | null> {
  // Editing the time resets whichever reminders haven't fired yet, so they're
  // recomputed against the new schedule instead of silently skipped.
  await query(
    `UPDATE events
     SET title = $1, description = $2, type = $3, is_tentative = $4, start_at = $5, end_at = $6,
         assignee_id = $7, status = $8::text, ${completedColumns("$8::text", "$10")}, ${reviewColumn("$8::text")},
         requires_deliverable = COALESCE($11::boolean, requires_deliverable),
         start_reminder_sent_at = CASE WHEN start_at IS DISTINCT FROM $5 THEN NULL ELSE start_reminder_sent_at END,
         end_reminder_sent_at = CASE WHEN end_at IS DISTINCT FROM $6 THEN NULL ELSE end_reminder_sent_at END,
         overdue_reminder_sent_at = CASE WHEN start_at IS DISTINCT FROM $5 OR end_at IS DISTINCT FROM $6
                                         THEN NULL ELSE overdue_reminder_sent_at END
     WHERE id = $9`,
    [
      input.title,
      input.description,
      input.type,
      input.isTentative,
      input.startAt,
      input.endAt,
      input.assigneeId,
      input.status,
      id,
      input.actorUid,
      input.requiresDeliverable ?? null,
    ]
  );
  return getEventById(id);
}

// Uploaded deliverable files go too (best-effort, after the rows are gone —
// same as deleting a step).
export async function deleteEvent(id: number): Promise<void> {
  const blobUrls = await deliverableBlobUrlsForEvents([id]);
  await query(`DELETE FROM events WHERE id = $1`, [id]);
  await Promise.all(blobUrls.map((url) => deleteStoredFile(url)));
}

// An item's work — deliverables and minutes — plus, for a Strategy step,
// which plan it's in. Loaded when the calendar's item view opens (the month
// list doesn't carry it) and by the Done gate for a plain Calendar item.
export type EventWork = EventWorkView;

export async function getEventWork(id: number): Promise<EventWork | null> {
  const res = await query<EventWork>(
    `SELECT ${deliverableDefsJson("e.id")} AS deliverable_defs,
            ${minutesOfMeetingJson("e.id")} AS minutes_of_meeting,
            (SELECT json_build_object('id', s.id, 'plan_id', s.plan_id, 'plan_name', p.name,
               'prerequisites', COALESCE(
                 (SELECT json_agg(json_build_object('title', pe.title, 'status', pe.status) ORDER BY pe.start_at)
                  FROM step_prerequisites sp
                  JOIN steps ps ON ps.id = sp.prerequisite_step_id
                  JOIN events pe ON pe.id = ps.event_id
                  WHERE sp.step_id = s.id),
                 '[]'))
             FROM steps s JOIN plans p ON p.id = s.plan_id WHERE s.event_id = e.id) AS step
     FROM events e WHERE e.id = $1`,
    [id]
  );
  return res.rows[0] ?? null;
}

// Events matching `where` (a WHERE … ORDER BY clause over alias `e`), as
// full EventRows — used by the reminder sweep (lib/itemReminders.ts).
export async function queryEvents(where: string, params: unknown[] = []): Promise<EventRow[]> {
  const res = await query<EventRow>(`${SELECT_BASE} ${where}`, params);
  return res.rows;
}

export async function getAttendeeIds(eventId: number): Promise<number[]> {
  const res = await query<{ user_id: number }>(
    `SELECT user_id FROM event_attendees WHERE event_id = $1 ORDER BY user_id ASC`,
    [eventId]
  );
  return res.rows.map((r) => r.user_id);
}

// Replaces a meeting's full attendee list — the creator is NOT automatically
// included; they're just another optional invitee, same as anyone else.
// Returns which ids were newly added/removed vs. before, so the caller can
// email the right people.
export async function setAttendees(
  eventId: number,
  requestedIds: number[]
): Promise<{ added: number[]; removed: number[] }> {
  const before = await getAttendeeIds(eventId);
  const beforeSet = new Set(before);
  const next = Array.from(new Set(requestedIds));
  const nextSet = new Set(next);

  const added = next.filter((id) => !beforeSet.has(id));
  const removed = before.filter((id) => !nextSet.has(id));

  // Delete + re-insert in one transaction (0.4.64, v5 "Half-done and
  // double-run writes" item 10): a failing insert used to leave the meeting
  // with no attendees at all.
  await withTransaction((client) => replaceAttendees(client, eventId, next));
  return { added, removed };
}

// Delete + re-insert on a caller's transaction client — shared by
// setAttendees() and createEvent().
async function replaceAttendees(client: PoolClient, eventId: number, userIds: number[]): Promise<void> {
  await client.query(`DELETE FROM event_attendees WHERE event_id = $1`, [eventId]);
  if (userIds.length > 0) {
    const values = userIds.map((_, i) => `($1, $${i + 2})`).join(", ");
    await client.query(`INSERT INTO event_attendees (event_id, user_id) VALUES ${values}`, [eventId, ...userIds]);
  }
}

// Same window as listEventsBetween, but scoped to one
// recipient: meetings only count if they're an attendee; tasks count if
// they're the assignee, or always for admin-level (mirrors the elevated
// task visibility/permissions admin-level already has via resolveTaskAssignment/
// canEditTask). Used to build per-recipient digest emails.
export async function listEventsForRecipient(
  start: Date,
  end: Date,
  userId: number,
  role: UserRole
): Promise<EventRow[]> {
  const includeAllTasks = role !== "user";
  const res = await query<EventRow>(
    `${SELECT_BASE}
     WHERE (
       (e.is_tentative = false AND e.start_at >= $1 AND e.start_at < $2)
       OR (e.is_tentative = true AND e.start_at < $2 AND e.end_at >= $1)
     )
     AND (
       (e.type = 'meeting' AND EXISTS (SELECT 1 FROM event_attendees ea WHERE ea.event_id = e.id AND ea.user_id = $3))
       OR (e.type = 'task' AND ($4 OR e.assignee_id = $3))
     )
     ORDER BY e.start_at ASC`,
    [start, end, userId, includeAllTasks]
  );
  return res.rows;
}

