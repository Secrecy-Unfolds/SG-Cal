// Investor & Government Relations, part 2 (0.5.101, docs/erp-v6-roadmap.md):
// meetings, calls, emails, visits and documents sent, with their follow-ups.
//
// A follow-up is for the relationship owner (or, with no owner, whoever
// logged it): theirs on the Follow-ups list, and theirs the reminder email
// the sweep sends on the morning it's due (sendFollowUpReminders). A future
// meeting, call or visit can go on the Calendar as a meeting for our
// attendees (the user's "go" on the defaults, 2026-12-08).
import { query, withTransaction } from "@/lib/db";
import { createEvent, getEventById, setAttendees, updateEvent } from "@/lib/events";
import { initialItemStatus } from "@/lib/itemStatus";
import { eventCreatedEmail } from "@/lib/emailTemplates";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { muscatInputToUTC, todayMuscat, getMuscatNowParts } from "@/lib/time";
import { followUpDueEmail } from "@/lib/relationsEmailTemplates";
import { RelationConflictError } from "@/lib/relations";
import {
  CALENDAR_KINDS,
  RELATION_KIND_LABELS,
  calendarTitle,
  type InteractionInput,
  type InteractionKind,
  type RelationKind,
} from "@/lib/relationsDisplay";

export type InteractionPerson = { id: number; name: string };

export type InteractionRow = {
  id: number;
  org_id: number;
  kind: InteractionKind;
  happened_at: Date;
  duration_minutes: number | null;
  subject: string;
  notes: string;
  next_step: string;
  follow_up_on: string | null;
  follow_up_done_at: Date | null;
  follow_up_done_by_name: string | null;
  // Null once the Calendar meeting is deleted there.
  calendar_event_id: number | null;
  created_by: number | null;
  created_by_name: string | null;
  created_at: Date;
  users: InteractionPerson[];
  contacts: InteractionPerson[];
};

const USER_NAME = (alias: string) => `COALESCE(NULLIF(${alias}.name, ''), ${alias}.username)`;

const INTERACTION_SELECT = `
  SELECT i.id, i.org_id, i.kind, i.happened_at, i.duration_minutes, i.subject, i.notes, i.next_step,
         i.follow_up_on, i.follow_up_done_at, ${USER_NAME("fd")} AS follow_up_done_by_name,
         e.id AS calendar_event_id, i.created_by, ${USER_NAME("cb")} AS created_by_name, i.created_at,
         COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', ${USER_NAME("u")}) ORDER BY ${USER_NAME("u")})
                   FROM relation_interaction_users iu JOIN users u ON u.id = iu.user_id WHERE iu.interaction_id = i.id), '[]') AS users,
         COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.name)
                   FROM relation_interaction_contacts ic JOIN relation_contacts c ON c.id = ic.contact_id WHERE ic.interaction_id = i.id), '[]') AS contacts
  FROM relation_interactions i
  LEFT JOIN users fd ON fd.id = i.follow_up_done_by
  LEFT JOIN users cb ON cb.id = i.created_by
  LEFT JOIN events e ON e.id = i.calendar_event_id
`;

export async function listInteractions(orgId: number): Promise<InteractionRow[]> {
  const res = await query<InteractionRow>(`${INTERACTION_SELECT} WHERE i.org_id = $1 ORDER BY i.happened_at DESC, i.id DESC`, [orgId]);
  return res.rows;
}

export async function getInteraction(id: number): Promise<InteractionRow | null> {
  const res = await query<InteractionRow>(`${INTERACTION_SELECT} WHERE i.id = $1`, [id]);
  return res.rows[0] ?? null;
}

type OrgInfo = { id: number; name: string; kind: RelationKind };

async function getOrgInfo(orgId: number): Promise<OrgInfo | null> {
  const res = await query<OrgInfo>(
    `SELECT o.id, COALESCE(i.name, s.name) AS name, CASE WHEN o.investor_id IS NOT NULL THEN 'investor' ELSE 'government' END AS kind
     FROM relation_orgs o LEFT JOIN investors i ON i.id = o.investor_id LEFT JOIN government_supporters s ON s.id = o.supporter_id
     WHERE o.id = $1`,
    [orgId]
  );
  return res.rows[0] ?? null;
}

// Our people must have accounts, and theirs must be this organization's.
async function assertPeople(orgId: number, input: InteractionInput): Promise<void> {
  if (input.userIds.length > 0) {
    const res = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM users WHERE id = ANY($1::int[])`, [input.userIds]);
    if (res.rows[0].n !== input.userIds.length) {
      throw new RelationConflictError("One of the people picked from our side no longer has an account: reload the page and pick again.");
    }
  }
  if (input.contactIds.length > 0) {
    const res = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM relation_contacts WHERE org_id = $1 AND id = ANY($2::int[])`, [
      orgId,
      input.contactIds,
    ]);
    if (res.rows[0].n !== input.contactIds.length) {
      throw new RelationConflictError("One of their people was removed: reload the page and pick again.");
    }
  }
}

function times(input: InteractionInput): { start: Date; end: Date } {
  const start = muscatInputToUTC(input.date, input.time);
  return { start, end: new Date(start.getTime() + (input.durationMinutes ?? 60) * 60_000) };
}

function calendarDescription(input: InteractionInput): string {
  return `${input.subject}\n\nFrom Investor & Government Relations.`;
}

async function replacePeople(
  client: { query: (sql: string, params: unknown[]) => Promise<unknown> },
  id: number,
  input: InteractionInput
): Promise<void> {
  await client.query(`DELETE FROM relation_interaction_users WHERE interaction_id = $1`, [id]);
  await client.query(`DELETE FROM relation_interaction_contacts WHERE interaction_id = $1`, [id]);
  if (input.userIds.length > 0) {
    await client.query(`INSERT INTO relation_interaction_users (interaction_id, user_id) SELECT $1, unnest($2::int[])`, [id, input.userIds]);
  }
  if (input.contactIds.length > 0) {
    await client.query(`INSERT INTO relation_interaction_contacts (interaction_id, contact_id) SELECT $1, unnest($2::int[])`, [
      id,
      input.contactIds,
    ]);
  }
}

// A Calendar meeting for our attendees, invited by email the way the
// Calendar invites them. Only for a future meeting, call or visit.
async function putOnCalendar(org: OrgInfo, input: InteractionInput, actorId: number): Promise<number | null> {
  const { start, end } = times(input);
  if (!input.onCalendar || !CALENDAR_KINDS.includes(input.kind) || start.getTime() <= Date.now()) return null;
  const result = await createEvent({
    title: calendarTitle(input.kind, org.name),
    description: calendarDescription(input),
    type: "meeting",
    isTentative: false,
    startAt: start,
    endAt: end,
    createdBy: actorId,
    assigneeId: null,
    status: initialItemStatus("meeting", null),
    attendeeIds: input.userIds,
  });
  if (!result) return null;
  const emails = await getEmailsByIds(result.event.attendees.map((a) => a.id));
  if (emails.length > 0) {
    const { subject, html } = eventCreatedEmail(result.event);
    sendMailInBackground({ to: emails, subject, html });
  }
  return result.event.id;
}

export type SavedInteraction = { interaction: InteractionRow; calendarFailed: boolean };

export async function createInteraction(orgId: number, input: InteractionInput, actorId: number): Promise<SavedInteraction | null> {
  const org = await getOrgInfo(orgId);
  if (!org) return null;
  await assertPeople(orgId, input);
  const { start } = times(input);
  const id = await withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO relation_interactions (org_id, kind, happened_at, duration_minutes, subject, notes, next_step, follow_up_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [orgId, input.kind, start, input.durationMinutes, input.subject, input.notes, input.nextStep, input.followUpOn, actorId]
    );
    await replacePeople(client, res.rows[0].id, input);
    await client.query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [orgId]);
    return res.rows[0].id;
  });
  // The Calendar after the record is safe: a failure there loses nothing.
  let calendarFailed = false;
  try {
    const eventId = await putOnCalendar(org, input, actorId);
    if (eventId) await query(`UPDATE relation_interactions SET calendar_event_id = $1 WHERE id = $2`, [eventId, id]);
  } catch (err) {
    console.error("[relations] couldn't put the meeting on the Calendar", err);
    calendarFailed = true;
  }
  return { interaction: (await getInteraction(id))!, calendarFailed };
}

// A changed follow-up date is reminded again; no follow-up date, nothing to
// do. The Calendar meeting, if there is one, follows the new time, title and
// attendees (its status and minutes stay as they are on the Calendar).
export async function updateInteraction(id: number, input: InteractionInput, actorId: number): Promise<SavedInteraction | null> {
  const current = await getInteraction(id);
  if (!current) return null;
  const org = await getOrgInfo(current.org_id);
  if (!org) return null;
  await assertPeople(current.org_id, input);
  const { start, end } = times(input);
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE relation_interactions SET kind = $2, happened_at = $3, duration_minutes = $4, subject = $5, notes = $6, next_step = $7,
         follow_up_on = $8,
         follow_up_reminded_at = CASE WHEN follow_up_on IS DISTINCT FROM $8 THEN NULL ELSE follow_up_reminded_at END,
         follow_up_done_at = CASE WHEN $8::date IS NULL THEN NULL ELSE follow_up_done_at END,
         follow_up_done_by = CASE WHEN $8::date IS NULL THEN NULL ELSE follow_up_done_by END,
         updated_at = now()
       WHERE id = $1`,
      [id, input.kind, start, input.durationMinutes, input.subject, input.notes, input.nextStep, input.followUpOn]
    );
    await replacePeople(client, id, input);
    await client.query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [current.org_id]);
  });

  let calendarFailed = false;
  try {
    const event = current.calendar_event_id ? await getEventById(current.calendar_event_id) : null;
    if (event) {
      await updateEvent(event.id, {
        title: calendarTitle(input.kind, org.name),
        description: calendarDescription(input),
        type: "meeting",
        isTentative: false,
        startAt: start,
        endAt: end,
        assigneeId: null,
        status: event.status,
        actorUid: actorId,
      });
      await setAttendees(event.id, input.userIds);
    } else {
      const eventId = await putOnCalendar(org, input, actorId);
      if (eventId) await query(`UPDATE relation_interactions SET calendar_event_id = $1 WHERE id = $2`, [eventId, id]);
    }
  } catch (err) {
    console.error("[relations] couldn't update the Calendar meeting", err);
    calendarFailed = true;
  }
  return { interaction: (await getInteraction(id))!, calendarFailed };
}

// The Calendar meeting stays (it may have minutes); delete it there if it's
// cancelled.
export async function deleteInteraction(id: number): Promise<boolean> {
  const res = await query<{ org_id: number }>(`DELETE FROM relation_interactions WHERE id = $1 RETURNING org_id`, [id]);
  if (!res.rows[0]) return false;
  await query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [res.rows[0].org_id]);
  return true;
}

// Null when it's gone; "none" when it has no follow-up to mark.
export async function setFollowUpDone(id: number, done: boolean, actorId: number): Promise<InteractionRow | null | "none"> {
  const current = await getInteraction(id);
  if (!current) return null;
  if (!current.follow_up_on) return "none";
  await query(
    `UPDATE relation_interactions
     SET follow_up_done_at = CASE WHEN $2 THEN COALESCE(follow_up_done_at, now()) ELSE NULL END,
         follow_up_done_by = CASE WHEN $2 THEN COALESCE(follow_up_done_by, $3) ELSE NULL END,
         updated_at = now()
     WHERE id = $1`,
    [id, done, actorId]
  );
  return getInteraction(id);
}

// ---- The Follow-ups list ----

export type FollowUpRow = {
  id: number;
  org_id: number;
  org_kind: RelationKind;
  org_name: string;
  follow_up_on: string;
  next_step: string;
  subject: string;
  kind: InteractionKind;
  happened_at: Date;
  // the relationship owner, else whoever logged it
  for_user_id: number | null;
  for_name: string | null;
};

const FOLLOW_UP_SELECT = `
  SELECT i.id, i.org_id, CASE WHEN o.investor_id IS NOT NULL THEN 'investor' ELSE 'government' END AS org_kind,
         COALESCE(inv.name, s.name) AS org_name, i.follow_up_on, i.next_step, i.subject, i.kind, i.happened_at,
         COALESCE(o.owner_id, i.created_by) AS for_user_id, ${USER_NAME("fu")} AS for_name
  FROM relation_interactions i
  JOIN relation_orgs o ON o.id = i.org_id
  LEFT JOIN investors inv ON inv.id = o.investor_id
  LEFT JOIN government_supporters s ON s.id = o.supporter_id
  LEFT JOIN users fu ON fu.id = COALESCE(o.owner_id, i.created_by)
`;

// Every open follow-up (or only this person's), soonest first.
export async function listOpenFollowUps(forUserId: number | null = null): Promise<FollowUpRow[]> {
  const res = await query<FollowUpRow>(
    `${FOLLOW_UP_SELECT}
     WHERE i.follow_up_on IS NOT NULL AND i.follow_up_done_at IS NULL
       AND ($1::int IS NULL OR COALESCE(o.owner_id, i.created_by) = $1)
     ORDER BY i.follow_up_on, lower(COALESCE(inv.name, s.name)), i.id
     LIMIT 500`,
    [forUserId]
  );
  return res.rows;
}

// ---- The reminder (the sweep's "sweep.relations" step) ----

// From this Muscat time on the due day, so it doesn't land at midnight.
export const FOLLOW_UP_REMINDER_FROM = "07:00";

// Claims each due follow-up (two overlapping sweeps can't both send one)
// and emails its owner. Returns how many were sent.
export async function sendFollowUpReminders(): Promise<number> {
  const { hhmm } = getMuscatNowParts();
  if (hhmm < FOLLOW_UP_REMINDER_FROM) return 0;
  const today = todayMuscat();
  const due = await query<FollowUpRow>(
    `${FOLLOW_UP_SELECT}
     WHERE i.follow_up_on IS NOT NULL AND i.follow_up_on <= $1::date
       AND i.follow_up_done_at IS NULL AND i.follow_up_reminded_at IS NULL
     ORDER BY i.follow_up_on, i.id
     LIMIT 200`,
    [today]
  );
  let sent = 0;
  for (const f of due.rows) {
    const claim = await query(`UPDATE relation_interactions SET follow_up_reminded_at = now() WHERE id = $1 AND follow_up_reminded_at IS NULL`, [f.id]);
    if ((claim.rowCount ?? 0) === 0 || f.for_user_id === null) continue;
    const emails = await getEmailsByIds([f.for_user_id]);
    if (emails.length === 0) continue;
    const { subject, html } = followUpDueEmail({
      orgName: f.org_name,
      orgKindLabel: RELATION_KIND_LABELS[f.org_kind],
      nextStep: f.next_step,
      subject: f.subject,
      happenedAt: f.happened_at,
      dueOn: f.follow_up_on,
      overdue: f.follow_up_on < today,
    });
    sendMailInBackground({ to: emails, subject, html });
    sent++;
  }
  return sent;
}
