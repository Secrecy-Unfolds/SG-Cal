import { query } from "@/lib/db";
import { queryEvents, type EventRow } from "@/lib/events";
import type { StepReminder } from "@/lib/planSteps";
import { FINISHED_STATUS_SQL } from "@/lib/itemStatus";

// One reminder sweep for every meeting and task — plain Calendar items and
// Strategy steps alike (docs/erp-v5-roadmap.md, "Calendar ↔ Strategy",
// phase 4, 0.4.75). Before, Calendar had "starting soon / due soon" emails
// that skipped step events, and steps had their own upcoming + overdue
// sweep. Reminder state lives on the event (db/schema.sql); the cron route
// (/api/cron/reminder-sweep) claims each one before emailing, so two
// overlapping sweeps can't send it twice (0.4.65).
//
// - Upcoming: a meeting starting within the hour (to its attendees), a task
//   due within 3 hours (its assignee + Admin subscribers).
// - Overdue: a task past its due time with an assignee, or a meeting that
//   has ended (or started, if it has no end time) with attendees — while
//   still unfinished. Plain items already past due when this shipped were
//   marked reminded by the migration: only items due after it get one.
// Finished items (Done/Skipped/N/A; a meeting's Attended/Cancelled) get
// neither; Blocked still does.
// Tentative meetings have no fixed time, so they never qualify.

export type ItemReminder = {
  event: EventRow;
  // Set when the item is a Strategy step — its email names the plan.
  step: { plan_name: string } | null;
};

const UNFINISHED = `e.status NOT IN ${FINISHED_STATUS_SQL}`;
const HAS_ATTENDEES = `EXISTS (SELECT 1 FROM event_attendees ea WHERE ea.event_id = e.id)`;

export async function listItemsNeedingUpcomingReminder(): Promise<ItemReminder[]> {
  return withSteps(
    await queryEvents(
      `WHERE e.is_tentative = false AND ${UNFINISHED} AND (
         (e.type = 'meeting' AND e.start_reminder_sent_at IS NULL
            AND e.start_at > now() AND e.start_at <= now() + interval '1 hour' AND ${HAS_ATTENDEES})
         OR (e.type = 'task' AND e.end_at IS NOT NULL AND e.end_reminder_sent_at IS NULL
            AND e.end_at > now() AND e.end_at <= now() + interval '3 hours')
       )
       ORDER BY e.start_at ASC`
    )
  );
}

export async function listItemsNeedingOverdueReminder(): Promise<ItemReminder[]> {
  return withSteps(
    await queryEvents(
      `WHERE e.is_tentative = false AND ${UNFINISHED} AND e.overdue_reminder_sent_at IS NULL AND (
         (e.type = 'task' AND e.assignee_id IS NOT NULL AND e.end_at IS NOT NULL AND e.end_at < now())
         OR (e.type = 'meeting' AND COALESCE(e.end_at, e.start_at) < now() AND ${HAS_ATTENDEES})
       )
       ORDER BY e.start_at ASC`
    )
  );
}

async function withSteps(events: EventRow[]): Promise<ItemReminder[]> {
  if (events.length === 0) return [];
  const res = await query<{ event_id: number; plan_name: string }>(
    `SELECT s.event_id, p.name AS plan_name FROM steps s JOIN plans p ON p.id = s.plan_id
     WHERE s.event_id = ANY($1::int[])`,
    [events.map((e) => e.id)]
  );
  const steps = new Map(res.rows.map((r) => [r.event_id, { plan_name: r.plan_name }]));
  return events.map((event) => ({ event, step: steps.get(event.id) ?? null }));
}

// Claims: mark it sent only if it isn't yet, and say whether this caller did.
export async function claimUpcomingReminder(event: Pick<EventRow, "id" | "type">): Promise<boolean> {
  const col = event.type === "meeting" ? "start_reminder_sent_at" : "end_reminder_sent_at";
  const res = await query(`UPDATE events SET ${col} = now() WHERE id = $1 AND ${col} IS NULL`, [event.id]);
  return (res.rowCount ?? 0) > 0;
}

export async function claimOverdueReminder(eventId: number): Promise<boolean> {
  const res = await query(
    `UPDATE events SET overdue_reminder_sent_at = now() WHERE id = $1 AND overdue_reminder_sent_at IS NULL`,
    [eventId]
  );
  return (res.rowCount ?? 0) > 0;
}

// The shape the plan-aware step emails take (lib/planEmailTemplates.ts).
export function stepReminderFor(item: ItemReminder): StepReminder | null {
  if (!item.step) return null;
  const e = item.event;
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    step_type: e.type,
    start_at: e.start_at,
    end_at: e.end_at,
    assignee_id: e.assignee_id,
    attendee_ids: e.attendees.map((a) => a.id),
    plan_name: item.step.plan_name,
  };
}

// Who a reminder is for: a task's assignee, a meeting's attendees.
export function reminderPeopleIds(e: Pick<EventRow, "type" | "assignee_id" | "attendees">): number[] {
  if (e.type === "task") return e.assignee_id !== null ? [e.assignee_id] : [];
  return e.attendees.map((a) => a.id);
}
