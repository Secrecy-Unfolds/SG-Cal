import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import type { UserRole } from "@/lib/users";
import type { TaskStatus } from "@/lib/eventDisplay";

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
};

const SELECT_BASE = `
  SELECT e.id, e.title, e.description, e.type, e.is_tentative, e.start_at, e.end_at, e.created_by,
         u.username AS created_by_username, e.created_at,
         e.assignee_id, au.username AS assignee_username, e.status,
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
  | { ok: true; assigneeId: number | null; status: TaskStatus }
  | { ok: false; error: string; httpStatus: number };

// Resolves + validates who a task is assigned to and what status it lands
// on, given who's making the request:
// - Non-tasks (meetings) never have an assignee/status — always backlog/null.
// - A "user" can only assign to themselves (or leave unassigned).
// - Admin-level (admin/super_admin) can assign to anyone that exists.
// - Unassigned always means status "backlog"; assigning defaults to
//   "pending" unless a different valid status was explicitly requested.
// - Setting status to "closed" (from anything else, including on create)
//   requires admin-level — this is the "Review Needed -> Closed" gate,
//   generalized so a non-admin can't shortcut it via a different status.
export async function resolveTaskAssignment(input: {
  type: EventType;
  actorUid: number;
  actorRole: UserRole;
  requestedAssigneeId: number | null;
  requestedStatus: TaskStatus | null;
  previousStatus?: TaskStatus;
}): Promise<TaskAssignmentResult> {
  if (input.type !== "task") {
    return { ok: true, assigneeId: null, status: "backlog" };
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

  const status: TaskStatus =
    assigneeId === null
      ? "backlog"
      : input.requestedStatus && input.requestedStatus !== "backlog"
      ? input.requestedStatus
      : "pending";

  if (status === "closed" && status !== input.previousStatus && input.actorRole === "user") {
    return { ok: false, error: "Only Admin level can close a task", httpStatus: 403 };
  }

  return { ok: true, assigneeId, status };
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
}): Promise<CreateEventResult | null> {
  const attendeeIds = input.type === "meeting" ? Array.from(new Set(input.attendeeIds ?? [])) : [];
  const outcome = await withTransaction(async (client) => {
    // ON CONFLICT … WHERE: only the event's own creator can land on it (a
    // key is an unguessable random string, but don't rely on that alone).
    // Changed times reset their reminder flags, as updateEvent() does.
    // `xmax = 0` is true for a freshly inserted row, false for an updated one.
    const res = await client.query<{ id: number; created: boolean }>(
      `INSERT INTO events (title, description, type, is_tentative, start_at, end_at, created_by, assignee_id, status, client_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (client_key) WHERE client_key IS NOT NULL DO UPDATE SET
         title = EXCLUDED.title, description = EXCLUDED.description, type = EXCLUDED.type,
         is_tentative = EXCLUDED.is_tentative, start_at = EXCLUDED.start_at, end_at = EXCLUDED.end_at,
         assignee_id = EXCLUDED.assignee_id, status = EXCLUDED.status,
         start_reminder_sent_at = CASE WHEN events.start_at IS DISTINCT FROM EXCLUDED.start_at THEN NULL ELSE events.start_reminder_sent_at END,
         end_reminder_sent_at = CASE WHEN events.end_at IS DISTINCT FROM EXCLUDED.end_at THEN NULL ELSE events.end_reminder_sent_at END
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
  }
): Promise<EventRow | null> {
  // Editing the time resets whichever reminders haven't fired yet, so they're
  // recomputed against the new schedule instead of silently skipped.
  await query(
    `UPDATE events
     SET title = $1, description = $2, type = $3, is_tentative = $4, start_at = $5, end_at = $6,
         assignee_id = $7, status = $8,
         start_reminder_sent_at = CASE WHEN start_at IS DISTINCT FROM $5 THEN NULL ELSE start_reminder_sent_at END,
         end_reminder_sent_at = CASE WHEN end_at IS DISTINCT FROM $6 THEN NULL ELSE end_reminder_sent_at END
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
    ]
  );
  return getEventById(id);
}

export async function deleteEvent(id: number): Promise<void> {
  await query(`DELETE FROM events WHERE id = $1`, [id]);
}

// Meetings starting within the next hour that haven't had their "starting soon"
// email sent yet. Tentative meetings have no fixed start, so they never qualify.
// A Process/Strategy step's backing event is excluded from both this and the
// task query below — steps get their own plan-aware reminders
// (lib/planSteps.ts's listStepsNeedingUpcomingReminder), which also skip a
// step that's already done/skipped/n-a (a Calendar event can't know that).
export async function listMeetingsNeedingStartReminder(): Promise<EventRow[]> {
  const res = await query<EventRow>(
    `${SELECT_BASE}
     WHERE e.type = 'meeting'
       AND e.is_tentative = false
       AND e.start_reminder_sent_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM steps st WHERE st.event_id = e.id)
       AND e.start_at > now()
       AND e.start_at <= now() + interval '1 hour'
     ORDER BY e.start_at ASC`
  );
  return res.rows;
}

// Tasks ending within the next 3 hours that haven't had their "due soon" email sent yet.
export async function listTasksNeedingEndReminder(): Promise<EventRow[]> {
  const res = await query<EventRow>(
    `${SELECT_BASE}
     WHERE e.type = 'task'
       AND e.end_at IS NOT NULL
       AND e.end_reminder_sent_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM steps st WHERE st.event_id = e.id)
       AND e.end_at > now()
       AND e.end_at <= now() + interval '3 hours'
     ORDER BY e.end_at ASC`
  );
  return res.rows;
}

// Claims (0.4.65, v5 "Half-done and double-run writes" item 11): mark the
// reminder sent only if it isn't yet, and say whether this caller did — the
// sweep sends only on a successful claim, so two overlapping sweeps can't
// both email the same reminder.
export async function markStartReminderSent(id: number): Promise<boolean> {
  const res = await query(`UPDATE events SET start_reminder_sent_at = now() WHERE id = $1 AND start_reminder_sent_at IS NULL`, [id]);
  return (res.rowCount ?? 0) > 0;
}

export async function markEndReminderSent(id: number): Promise<boolean> {
  const res = await query(`UPDATE events SET end_reminder_sent_at = now() WHERE id = $1 AND end_reminder_sent_at IS NULL`, [id]);
  return (res.rowCount ?? 0) > 0;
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

