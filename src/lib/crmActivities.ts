// Customer Relations, part 3 (0.5.115, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15", item 3): meetings, calls, emails, demos, site visits
// and exhibitions with a customer or prospect, with their follow-ups. The
// same shape as Investor & Government Relations' (lib/relationInteractions.ts).
//
// A follow-up is for the opportunity's owner, else the customer's owner,
// else whoever logged it: theirs on Sales → Follow-ups, and theirs the email
// the sweep sends on the morning it's due. A future meeting, call, demo or
// site visit can go on the Calendar as a meeting for our side.
import { query, withTransaction } from "@/lib/db";
import { createEvent, getEventById, setAttendees, updateEvent } from "@/lib/events";
import { initialItemStatus } from "@/lib/itemStatus";
import { eventCreatedEmail } from "@/lib/emailTemplates";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { getMuscatNowParts, muscatInputToUTC, todayMuscat } from "@/lib/time";
import { crmFollowUpDueEmail } from "@/lib/crmEmailTemplates";
import { CrmConflictError } from "@/lib/crm";
import { CRM_TIMED_KINDS, crmCalendarTitle, type CrmActivityInput, type CrmActivityKind } from "@/lib/crmDisplay";

export type CrmActivityPerson = { id: number; name: string };

export type CrmActivityRow = {
  id: number;
  customer_id: number;
  opportunity_id: number | null;
  opportunity_name: string | null;
  kind: CrmActivityKind;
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
  users: CrmActivityPerson[];
  contacts: CrmActivityPerson[];
};

const USER_NAME = (alias: string) => `COALESCE(NULLIF(${alias}.name, ''), ${alias}.username)`;

const ACTIVITY_SELECT = `
  SELECT a.id, a.customer_id, a.opportunity_id, op.name AS opportunity_name, a.kind, a.happened_at, a.duration_minutes,
         a.subject, a.notes, a.next_step, a.follow_up_on::text AS follow_up_on, a.follow_up_done_at,
         ${USER_NAME("fd")} AS follow_up_done_by_name,
         e.id AS calendar_event_id, a.created_by, ${USER_NAME("cb")} AS created_by_name, a.created_at,
         COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', ${USER_NAME("u")}) ORDER BY ${USER_NAME("u")})
                   FROM crm_activity_users au JOIN users u ON u.id = au.user_id WHERE au.activity_id = a.id), '[]') AS users,
         COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.name)
                   FROM crm_activity_contacts ac JOIN crm_contacts c ON c.id = ac.contact_id WHERE ac.activity_id = a.id), '[]') AS contacts
  FROM crm_activities a
  LEFT JOIN crm_opportunities op ON op.id = a.opportunity_id
  LEFT JOIN users fd ON fd.id = a.follow_up_done_by
  LEFT JOIN users cb ON cb.id = a.created_by
  LEFT JOIN events e ON e.id = a.calendar_event_id
`;

export async function listCrmActivities(customerId: number): Promise<CrmActivityRow[]> {
  const res = await query<CrmActivityRow>(`${ACTIVITY_SELECT} WHERE a.customer_id = $1 ORDER BY a.happened_at DESC, a.id DESC`, [
    customerId,
  ]);
  return res.rows;
}

// 0.5.116: the ones about one opportunity (its page).
export async function listCrmActivitiesForOpportunity(opportunityId: number): Promise<CrmActivityRow[]> {
  const res = await query<CrmActivityRow>(`${ACTIVITY_SELECT} WHERE a.opportunity_id = $1 ORDER BY a.happened_at DESC, a.id DESC`, [
    opportunityId,
  ]);
  return res.rows;
}

export async function getCrmActivity(id: number): Promise<CrmActivityRow | null> {
  const res = await query<CrmActivityRow>(`${ACTIVITY_SELECT} WHERE a.id = $1`, [id]);
  return res.rows[0] ?? null;
}

async function getCustomerName(customerId: number): Promise<string | null> {
  const res = await query<{ name: string }>(`SELECT name FROM customers WHERE id = $1`, [customerId]);
  return res.rows[0]?.name ?? null;
}

// Our people must have accounts; theirs, and the opportunity, must be this
// customer's.
async function assertLinks(customerId: number, input: CrmActivityInput): Promise<void> {
  if (input.userIds.length > 0) {
    const res = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM users WHERE id = ANY($1::int[])`, [input.userIds]);
    if (res.rows[0].n !== input.userIds.length) {
      throw new CrmConflictError("One of the people picked from our side no longer has an account: reload the page and pick again.");
    }
  }
  if (input.contactIds.length > 0) {
    const res = await query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM crm_contacts WHERE customer_id = $1 AND id = ANY($2::int[])`,
      [customerId, input.contactIds]
    );
    if (res.rows[0].n !== input.contactIds.length) throw new CrmConflictError("One of their people was removed: reload the page and pick again.");
  }
  if (input.opportunityId !== null) {
    const res = await query(`SELECT 1 FROM crm_opportunities WHERE id = $1 AND customer_id = $2`, [input.opportunityId, customerId]);
    if (res.rowCount === 0) throw new CrmConflictError("That opportunity was removed: reload the page and pick again.");
  }
}

function times(input: CrmActivityInput): { start: Date; end: Date } {
  const start = muscatInputToUTC(input.date, input.time);
  return { start, end: new Date(start.getTime() + (input.durationMinutes ?? 60) * 60_000) };
}

function calendarDescription(input: CrmActivityInput): string {
  return `${input.subject}\n\nFrom Sales & CRM.`;
}

type Queryable = { query: (sql: string, params: unknown[]) => Promise<unknown> };

async function replacePeople(client: Queryable, id: number, input: CrmActivityInput): Promise<void> {
  await client.query(`DELETE FROM crm_activity_users WHERE activity_id = $1`, [id]);
  await client.query(`DELETE FROM crm_activity_contacts WHERE activity_id = $1`, [id]);
  if (input.userIds.length > 0) {
    await client.query(`INSERT INTO crm_activity_users (activity_id, user_id) SELECT $1, unnest($2::int[])`, [id, input.userIds]);
  }
  if (input.contactIds.length > 0) {
    await client.query(`INSERT INTO crm_activity_contacts (activity_id, contact_id) SELECT $1, unnest($2::int[])`, [id, input.contactIds]);
  }
}

// A Calendar meeting for our side, invited by email the way the Calendar
// invites them. Only for a future meeting, call, demo or site visit.
async function putOnCalendar(customerName: string, input: CrmActivityInput, actorId: number): Promise<number | null> {
  const { start, end } = times(input);
  if (!input.onCalendar || !CRM_TIMED_KINDS.includes(input.kind) || start.getTime() <= Date.now()) return null;
  const result = await createEvent({
    title: crmCalendarTitle(input.kind, customerName),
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

export type SavedCrmActivity = { activity: CrmActivityRow; calendarFailed: boolean };

// Null when the customer is gone.
export async function createCrmActivity(customerId: number, input: CrmActivityInput, actorId: number): Promise<SavedCrmActivity | null> {
  const customerName = await getCustomerName(customerId);
  if (customerName === null) return null;
  await assertLinks(customerId, input);
  const { start } = times(input);
  const id = await withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO crm_activities (customer_id, opportunity_id, kind, happened_at, duration_minutes, subject, notes, next_step,
                                   follow_up_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [customerId, input.opportunityId, input.kind, start, input.durationMinutes, input.subject, input.notes, input.nextStep, input.followUpOn, actorId]
    );
    await replacePeople(client, res.rows[0].id, input);
    await client.query(`UPDATE crm_accounts SET updated_at = now() WHERE customer_id = $1`, [customerId]);
    return res.rows[0].id;
  });
  // The Calendar after the record is safe: a failure there loses nothing.
  let calendarFailed = false;
  try {
    const eventId = await putOnCalendar(customerName, input, actorId);
    if (eventId) await query(`UPDATE crm_activities SET calendar_event_id = $1 WHERE id = $2`, [eventId, id]);
  } catch (err) {
    console.error("[crm] couldn't put the meeting on the Calendar", err);
    calendarFailed = true;
  }
  return { activity: (await getCrmActivity(id))!, calendarFailed };
}

// A changed follow-up date is reminded again; no follow-up date clears its
// "done". The Calendar meeting, if there is one, follows the new time,
// title and our side (its status and minutes stay as they are there).
export async function updateCrmActivity(id: number, input: CrmActivityInput, actorId: number): Promise<SavedCrmActivity | null> {
  const current = await getCrmActivity(id);
  if (!current) return null;
  const customerName = await getCustomerName(current.customer_id);
  if (customerName === null) return null;
  await assertLinks(current.customer_id, input);
  const { start, end } = times(input);
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE crm_activities SET opportunity_id = $2, kind = $3, happened_at = $4, duration_minutes = $5, subject = $6, notes = $7,
         next_step = $8, follow_up_on = $9,
         follow_up_reminded_at = CASE WHEN follow_up_on IS DISTINCT FROM $9 THEN NULL ELSE follow_up_reminded_at END,
         follow_up_done_at = CASE WHEN $9::date IS NULL THEN NULL ELSE follow_up_done_at END,
         follow_up_done_by = CASE WHEN $9::date IS NULL THEN NULL ELSE follow_up_done_by END,
         updated_at = now()
       WHERE id = $1`,
      [id, input.opportunityId, input.kind, start, input.durationMinutes, input.subject, input.notes, input.nextStep, input.followUpOn]
    );
    await replacePeople(client, id, input);
    await client.query(`UPDATE crm_accounts SET updated_at = now() WHERE customer_id = $1`, [current.customer_id]);
  });

  let calendarFailed = false;
  try {
    const event = current.calendar_event_id ? await getEventById(current.calendar_event_id) : null;
    if (event) {
      await updateEvent(event.id, {
        title: crmCalendarTitle(input.kind, customerName),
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
      const eventId = await putOnCalendar(customerName, input, actorId);
      if (eventId) await query(`UPDATE crm_activities SET calendar_event_id = $1 WHERE id = $2`, [eventId, id]);
    }
  } catch (err) {
    console.error("[crm] couldn't update the Calendar meeting", err);
    calendarFailed = true;
  }
  return { activity: (await getCrmActivity(id))!, calendarFailed };
}

// The Calendar meeting stays (it may have minutes); delete it there if it's
// cancelled.
export async function removeCrmActivity(id: number): Promise<boolean> {
  const res = await query<{ customer_id: number }>(`DELETE FROM crm_activities WHERE id = $1 RETURNING customer_id`, [id]);
  if (!res.rows[0]) return false;
  await query(`UPDATE crm_accounts SET updated_at = now() WHERE customer_id = $1`, [res.rows[0].customer_id]);
  return true;
}

// Null when it's gone; "none" when it has no follow-up to mark.
export async function setCrmFollowUpDone(id: number, done: boolean, actorId: number): Promise<CrmActivityRow | null | "none"> {
  const current = await getCrmActivity(id);
  if (!current) return null;
  if (!current.follow_up_on) return "none";
  await query(
    `UPDATE crm_activities
     SET follow_up_done_at = CASE WHEN $2 THEN COALESCE(follow_up_done_at, now()) ELSE NULL END,
         follow_up_done_by = CASE WHEN $2 THEN COALESCE(follow_up_done_by, $3) ELSE NULL END,
         updated_at = now()
     WHERE id = $1`,
    [id, done, actorId]
  );
  return getCrmActivity(id);
}

// ---- The Follow-ups list ----

export type CrmFollowUpRow = {
  id: number;
  customer_id: number;
  customer_name: string;
  opportunity_name: string | null;
  follow_up_on: string;
  next_step: string;
  subject: string;
  kind: CrmActivityKind;
  happened_at: Date;
  // the opportunity's owner, else the customer's owner, else whoever logged it
  for_user_id: number | null;
  for_name: string | null;
};

const FOR_USER = "COALESCE(op.owner_id, acc.owner_id, a.created_by)";

const FOLLOW_UP_SELECT = `
  SELECT a.id, a.customer_id, c.name AS customer_name, op.name AS opportunity_name, a.follow_up_on::text AS follow_up_on,
         a.next_step, a.subject, a.kind, a.happened_at, ${FOR_USER} AS for_user_id, ${USER_NAME("fu")} AS for_name
  FROM crm_activities a
  JOIN customers c ON c.id = a.customer_id
  JOIN crm_accounts acc ON acc.customer_id = a.customer_id
  LEFT JOIN crm_opportunities op ON op.id = a.opportunity_id
  LEFT JOIN users fu ON fu.id = ${FOR_USER}
`;

// Every open follow-up (or only this person's), soonest first.
export async function listOpenCrmFollowUps(forUserId: number | null = null): Promise<CrmFollowUpRow[]> {
  const res = await query<CrmFollowUpRow>(
    `${FOLLOW_UP_SELECT}
     WHERE a.follow_up_on IS NOT NULL AND a.follow_up_done_at IS NULL
       AND ($1::int IS NULL OR ${FOR_USER} = $1)
     ORDER BY a.follow_up_on, lower(c.name), a.id
     LIMIT 500`,
    [forUserId]
  );
  return res.rows;
}

// ---- The reminder (the sweep's "sweep.crm" step) ----

// From this Muscat time on the due day, so it doesn't land at midnight.
export const CRM_FOLLOW_UP_REMINDER_FROM = "07:00";

// Claims each due follow-up (two overlapping sweeps can't both send one) and
// emails the person it's for. Returns how many were sent.
export async function sendCrmFollowUpReminders(): Promise<number> {
  const { hhmm } = getMuscatNowParts();
  if (hhmm < CRM_FOLLOW_UP_REMINDER_FROM) return 0;
  const today = todayMuscat();
  const due = await query<CrmFollowUpRow>(
    `${FOLLOW_UP_SELECT}
     WHERE a.follow_up_on IS NOT NULL AND a.follow_up_on <= $1::date
       AND a.follow_up_done_at IS NULL AND a.follow_up_reminded_at IS NULL
     ORDER BY a.follow_up_on, a.id
     LIMIT 200`,
    [today]
  );
  let sent = 0;
  for (const f of due.rows) {
    const claim = await query(`UPDATE crm_activities SET follow_up_reminded_at = now() WHERE id = $1 AND follow_up_reminded_at IS NULL`, [f.id]);
    if ((claim.rowCount ?? 0) === 0 || f.for_user_id === null) continue;
    const emails = await getEmailsByIds([f.for_user_id]);
    if (emails.length === 0) continue;
    const { subject, html } = crmFollowUpDueEmail({
      customerName: f.customer_name,
      opportunityName: f.opportunity_name,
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
