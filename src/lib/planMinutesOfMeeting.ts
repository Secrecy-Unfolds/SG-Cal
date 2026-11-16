import { query } from "@/lib/db";

// Single source of truth for the client-safe pieces lives in
// planMinutesOfMeetingDisplay.ts (no server-only imports) — see its own
// comment. Re-exported here so every existing server-side import site
// (lib/planSteps.ts, the API routes) keeps working unchanged.
export type { MinutesOfMeetingRow } from "@/lib/planMinutesOfMeetingDisplay";
export { isMinutesOfMeetingFilled } from "@/lib/planMinutesOfMeetingDisplay";

// One row per meeting — keyed by the event since 0.4.74 (was the step), so
// a plain Calendar meeting has minutes too. An upsert target, not
// insert-then-update. filled_by/filled_at update on every save, matching
// the "who last touched this" convention deliverable defs also use.
export async function upsertMinutesOfMeeting(
  eventId: number,
  input: { attendees: string; discussion: string; decisions: string; actionItems: string },
  filledBy: number
): Promise<void> {
  await query(
    `INSERT INTO minutes_of_meeting (event_id, attendees, discussion, decisions, action_items, filled_by, filled_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (event_id) DO UPDATE SET
       attendees = EXCLUDED.attendees,
       discussion = EXCLUDED.discussion,
       decisions = EXCLUDED.decisions,
       action_items = EXCLUDED.action_items,
       filled_by = EXCLUDED.filled_by,
       filled_at = now(),
       updated_at = now()`,
    [eventId, input.attendees, input.discussion, input.decisions, input.actionItems, filledBy]
  );
}

// The JSON for one event's minutes (or null), for a SELECT — `eventIdSql`
// is the column holding the event id in the outer query (e.g. "s.event_id").
export function minutesOfMeetingJson(eventIdSql: string): string {
  return `(SELECT json_build_object(
             'event_id', m.event_id, 'attendees', m.attendees, 'discussion', m.discussion,
             'decisions', m.decisions, 'action_items', m.action_items,
             'filled_by', m.filled_by, 'filled_by_username', mu.username, 'filled_at', m.filled_at,
             'created_at', m.created_at, 'updated_at', m.updated_at
           )
          FROM minutes_of_meeting m LEFT JOIN users mu ON mu.id = m.filled_by
          WHERE m.event_id = ${eventIdSql})`;
}
