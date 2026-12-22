// Customer Relations item 10 (0.5.121, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15", item 3 → 10): exhibitions, conferences, demo days and
// campaigns, our team going (with a Calendar meeting for them), and the
// leads captured there; converting a lead into a customer's person, and
// maybe an opportunity linked back to the event; each event's results; and
// the week-after reminder for leads nobody followed up (the sweep's
// "sweep.crm" step). The labels, checks and working-out are
// lib/crmEventsDisplay.ts.
import { query, runInTransaction, withTransaction } from "@/lib/db";
import { createEvent, getEventById, setAttendees, updateEvent } from "@/lib/events";
import { initialItemStatus } from "@/lib/itemStatus";
import { eventCreatedEmail } from "@/lib/emailTemplates";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { getMuscatNowParts, muscatInputToUTC, todayMuscat } from "@/lib/time";
import { CrmConflictError, createCrmAccount, createCrmContact, createCrmOpportunity, getCrmAccount } from "@/lib/crm";
import { crmLeadFollowUpEmail } from "@/lib/crmEmailTemplates";
import {
  CRM_EVENT_KIND_LABELS,
  CRM_LEAD_FOLLOW_UP_DAYS,
  addDays,
  crmEventResults,
  type CrmEventInput,
  type CrmEventKind,
  type CrmEventResults,
  type CrmLeadConvertInput,
  type CrmLeadInput,
  type CrmLeadStatus,
} from "@/lib/crmEventsDisplay";

const USER_NAME = (alias: string) => `COALESCE(NULLIF(${alias}.name, ''), ${alias}.username)`;

// ---- Events ----

export type CrmEventRow = {
  id: number;
  name: string;
  kind: CrmEventKind;
  starts_on: string;
  ends_on: string;
  location: string;
  cost: string | null;
  currency: string;
  goal: string;
  notes: string;
  owner_id: number | null;
  owner_name: string | null;
  calendar_event_id: number | null;
  staff: { id: number; name: string }[];
  created_at: Date;
};

export type CrmEventWithResults = CrmEventRow & { results: CrmEventResults };

const EVENT_SELECT = `
  SELECT ev.id, ev.name, ev.kind, ev.starts_on::text AS starts_on, ev.ends_on::text AS ends_on, ev.location, ev.cost::text AS cost,
         ev.currency, ev.goal, ev.notes, ev.owner_id, ${USER_NAME("ou")} AS owner_name, cal.id AS calendar_event_id,
         COALESCE((SELECT json_agg(json_build_object('id', su.id, 'name', ${USER_NAME("su")}) ORDER BY lower(${USER_NAME("su")}))
                   FROM crm_event_staff s JOIN users su ON su.id = s.user_id WHERE s.event_id = ev.id), '[]'::json) AS staff,
         ev.created_at
  FROM crm_events ev
  LEFT JOIN users ou ON ou.id = ev.owner_id
  LEFT JOIN events cal ON cal.id = ev.calendar_event_id
`;

// Each event's results, from its leads and the opportunities it brought.
async function withResults(rows: CrmEventRow[]): Promise<CrmEventWithResults[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [leads, opps] = await Promise.all([
    query<{ event_id: number; status: CrmLeadStatus }>(`SELECT event_id, status FROM crm_leads WHERE event_id = ANY($1::int[])`, [ids]),
    query<{ event_id: number; stage: string; value: string; currency: string }>(
      `SELECT event_id, stage, value::text AS value, currency FROM crm_opportunities WHERE event_id = ANY($1::int[])`,
      [ids]
    ),
  ]);
  return rows.map((r) => ({
    ...r,
    results: crmEventResults(
      r,
      leads.rows.filter((l) => l.event_id === r.id),
      opps.rows.filter((o) => o.event_id === r.id)
    ),
  }));
}

// Newest first.
export async function listCrmEvents(): Promise<CrmEventWithResults[]> {
  const res = await query<CrmEventRow>(`${EVENT_SELECT} ORDER BY ev.starts_on DESC, ev.id DESC`);
  return withResults(res.rows);
}

export async function getCrmEvent(id: number): Promise<CrmEventWithResults | null> {
  const res = await query<CrmEventRow>(`${EVENT_SELECT} WHERE ev.id = $1`, [id]);
  return res.rows[0] ? (await withResults(res.rows))[0] : null;
}

// The owner is often on the team too: each person is counted once.
async function assertUsersExist(ids: number[]): Promise<void> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return;
  const res = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM users WHERE id = ANY($1::int[])`, [unique]);
  if (res.rows[0].n !== unique.length) throw new CrmConflictError("Someone chosen no longer has an account; choose again");
}

function calendarTimes(input: CrmEventInput): { start: Date; end: Date } {
  return { start: muscatInputToUTC(input.startsOn, "09:00"), end: muscatInputToUTC(input.endsOn, "17:00") };
}

function calendarTitle(input: CrmEventInput): string {
  return `${CRM_EVENT_KIND_LABELS[input.kind]}: ${input.name}`;
}

function calendarDescription(input: CrmEventInput): string {
  return [input.location && `Where: ${input.location}`, input.goal && `Goal: ${input.goal}`, "From Sales & CRM → Events."].filter(Boolean).join("\n\n");
}

// A Calendar meeting for our team going, invited by email the way the
// Calendar invites them. Only while the event isn't over, and with a team.
async function putOnCalendar(input: CrmEventInput, actorId: number): Promise<number | null> {
  if (!input.onCalendar || input.staffIds.length === 0 || input.endsOn < todayMuscat()) return null;
  const { start, end } = calendarTimes(input);
  const result = await createEvent({
    title: calendarTitle(input),
    description: calendarDescription(input),
    type: "meeting",
    isTentative: false,
    startAt: start,
    endAt: end,
    createdBy: actorId,
    assigneeId: null,
    status: initialItemStatus("meeting", null),
    attendeeIds: input.staffIds,
  });
  if (!result) return null;
  const emails = await getEmailsByIds(result.event.attendees.map((a) => a.id));
  if (emails.length > 0) {
    const { subject, html } = eventCreatedEmail(result.event);
    sendMailInBackground({ to: emails, subject, html });
  }
  return result.event.id;
}

export type SavedCrmEvent = { event: CrmEventWithResults; calendarFailed: boolean };

export async function createCrmEvent(input: CrmEventInput, actorId: number): Promise<SavedCrmEvent> {
  await assertUsersExist([...input.staffIds, ...(input.ownerId ? [input.ownerId] : [])]);
  const id = await withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO crm_events (name, kind, starts_on, ends_on, location, cost, currency, goal, notes, owner_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [input.name, input.kind, input.startsOn, input.endsOn, input.location, input.cost, input.currency, input.goal, input.notes, input.ownerId, actorId]
    );
    if (input.staffIds.length > 0) {
      await client.query(`INSERT INTO crm_event_staff (event_id, user_id) SELECT $1, unnest($2::int[])`, [res.rows[0].id, input.staffIds]);
    }
    return res.rows[0].id;
  });
  // The Calendar after the record is safe: a failure there loses nothing.
  let calendarFailed = false;
  try {
    const eventId = await putOnCalendar(input, actorId);
    if (eventId) await query(`UPDATE crm_events SET calendar_event_id = $1 WHERE id = $2`, [eventId, id]);
  } catch (err) {
    console.error("[crm] couldn't put the event on the Calendar", err);
    calendarFailed = true;
  }
  return { event: (await getCrmEvent(id))!, calendarFailed };
}

// The Calendar meeting, if there is one, follows the new dates, title and
// team (its status and minutes stay as they are there).
export async function updateCrmEvent(id: number, input: CrmEventInput, actorId: number): Promise<SavedCrmEvent | null> {
  const current = await getCrmEvent(id);
  if (!current) return null;
  await assertUsersExist([...input.staffIds, ...(input.ownerId ? [input.ownerId] : [])]);
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE crm_events SET name = $2, kind = $3, starts_on = $4, ends_on = $5, location = $6, cost = $7, currency = $8, goal = $9,
              notes = $10, owner_id = $11, updated_at = now()
       WHERE id = $1`,
      [id, input.name, input.kind, input.startsOn, input.endsOn, input.location, input.cost, input.currency, input.goal, input.notes, input.ownerId]
    );
    await client.query(`DELETE FROM crm_event_staff WHERE event_id = $1`, [id]);
    if (input.staffIds.length > 0) {
      await client.query(`INSERT INTO crm_event_staff (event_id, user_id) SELECT $1, unnest($2::int[])`, [id, input.staffIds]);
    }
  });
  let calendarFailed = false;
  try {
    const event = current.calendar_event_id ? await getEventById(current.calendar_event_id) : null;
    if (event) {
      const { start, end } = calendarTimes(input);
      await updateEvent(event.id, {
        title: calendarTitle(input),
        description: calendarDescription(input),
        type: "meeting",
        isTentative: false,
        startAt: start,
        endAt: end,
        assigneeId: null,
        status: event.status,
        actorUid: actorId,
      });
      await setAttendees(event.id, input.staffIds);
    } else {
      const eventId = await putOnCalendar(input, actorId);
      if (eventId) await query(`UPDATE crm_events SET calendar_event_id = $1 WHERE id = $2`, [eventId, id]);
    }
  } catch (err) {
    console.error("[crm] couldn't update the event's Calendar meeting", err);
    calendarFailed = true;
  }
  return { event: (await getCrmEvent(id))!, calendarFailed };
}

// Its leads go with it; opportunities it brought stay (unlinked), and so
// does the Calendar meeting (it may have minutes; delete it there).
export async function deleteCrmEvent(id: number): Promise<boolean> {
  return ((await query(`DELETE FROM crm_events WHERE id = $1`, [id])).rowCount ?? 0) > 0;
}

// ---- Leads ----

export type CrmLeadRow = {
  id: number;
  event_id: number;
  person_name: string;
  organization: string;
  title: string;
  email: string;
  phone: string;
  interest: string;
  notes: string;
  owner_id: number | null;
  owner_name: string | null;
  status: CrmLeadStatus;
  status_changed_at: Date | null;
  customer_id: number | null;
  customer_name: string | null;
  contact_id: number | null;
  opportunity_id: number | null;
  opportunity_name: string | null;
  reminded_at: Date | null;
  created_at: Date;
};

const LEAD_SELECT = `
  SELECT l.id, l.event_id, l.person_name, l.organization, l.title, l.email, l.phone, l.interest, l.notes, l.owner_id,
         ${USER_NAME("lu")} AS owner_name, l.status, l.status_changed_at, l.customer_id, c.name AS customer_name, l.contact_id,
         l.opportunity_id, o.name AS opportunity_name, l.reminded_at, l.created_at
  FROM crm_leads l
  LEFT JOIN users lu ON lu.id = l.owner_id
  LEFT JOIN customers c ON c.id = l.customer_id
  LEFT JOIN crm_opportunities o ON o.id = l.opportunity_id
`;

// New first, then by organization and name.
export async function listCrmLeads(eventId: number): Promise<CrmLeadRow[]> {
  const res = await query<CrmLeadRow>(
    `${LEAD_SELECT} WHERE l.event_id = $1
     ORDER BY CASE l.status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 WHEN 'converted' THEN 2 ELSE 3 END,
              lower(l.organization), lower(l.person_name), l.id`,
    [eventId]
  );
  return res.rows;
}

// Every lead at every event, with the event's name and the owner's username
// (the leads import's "Download current records").
export async function listAllCrmLeads(): Promise<(CrmLeadRow & { event_name: string; owner_username: string | null })[]> {
  const res = await query<CrmLeadRow & { event_name: string; owner_username: string | null }>(
    `SELECT t.*, ev.name AS event_name, ou.username AS owner_username FROM (${LEAD_SELECT}) t
     JOIN crm_events ev ON ev.id = t.event_id LEFT JOIN users ou ON ou.id = t.owner_id
     ORDER BY ev.starts_on DESC, lower(t.organization), lower(t.person_name), t.id`
  );
  return res.rows;
}

export async function getCrmLead(id: number): Promise<CrmLeadRow | null> {
  const res = await query<CrmLeadRow>(`${LEAD_SELECT} WHERE l.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// The owner is whoever adds it unless one is chosen. Null when the event is gone.
export async function createCrmLead(eventId: number, input: CrmLeadInput, actorId: number): Promise<CrmLeadRow | null> {
  if (((await query(`SELECT 1 FROM crm_events WHERE id = $1`, [eventId])).rowCount ?? 0) === 0) return null;
  const ownerId = input.ownerId ?? actorId;
  await assertUsersExist([ownerId]);
  const res = await query<{ id: number }>(
    `INSERT INTO crm_leads (event_id, person_name, organization, title, email, phone, interest, notes, owner_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [eventId, input.personName, input.organization, input.title, input.email, input.phone, input.interest, input.notes, ownerId, actorId]
  );
  return getCrmLead(res.rows[0].id);
}

export async function updateCrmLead(id: number, input: CrmLeadInput): Promise<CrmLeadRow | null> {
  if (input.ownerId) await assertUsersExist([input.ownerId]);
  const res = await query(
    `UPDATE crm_leads SET person_name = $2, organization = $3, title = $4, email = $5, phone = $6, interest = $7, notes = $8,
            owner_id = $9, updated_at = now()
     WHERE id = $1`,
    [id, input.personName, input.organization, input.title, input.email, input.phone, input.interest, input.notes, input.ownerId]
  );
  return (res.rowCount ?? 0) > 0 ? getCrmLead(id) : null;
}

// Contacted, Discarded, or back to New. A converted lead stays converted.
export async function setCrmLeadStatus(id: number, status: Exclude<CrmLeadStatus, "converted">): Promise<CrmLeadRow | null> {
  const current = await getCrmLead(id);
  if (!current) return null;
  if (current.status === "converted") throw new CrmConflictError("This lead is already converted");
  await query(`UPDATE crm_leads SET status = $2, status_changed_at = now(), updated_at = now() WHERE id = $1`, [id, status]);
  return getCrmLead(id);
}

export async function deleteCrmLead(id: number): Promise<boolean> {
  return ((await query(`DELETE FROM crm_leads WHERE id = $1`, [id])).rowCount ?? 0) > 0;
}

// One step, all or nothing: the customer (a new prospect, or an existing
// one), the person there, maybe an opportunity (source Exhibition, linked
// to the event), and the lead marked Converted. Null when the lead is gone.
export async function convertCrmLead(id: number, input: CrmLeadConvertInput, actorId: number): Promise<CrmLeadRow | null> {
  const lead = await getCrmLead(id);
  if (!lead) return null;
  if (lead.status === "converted") throw new CrmConflictError("This lead is already converted");
  const event = await getCrmEvent(lead.event_id);
  if (!event) return null;
  const ownerId = lead.owner_id ?? actorId;
  await runInTransaction(async () => {
    let customerId: number;
    if (input.customerId !== null) {
      if (!(await getCrmAccount(input.customerId))) throw new CrmConflictError("That customer no longer exists; choose another");
      customerId = input.customerId;
    } else {
      const nc = input.newCustomer!;
      const created = await createCrmAccount(
        {
          name: nc.name,
          orgType: nc.orgType,
          status: "prospect",
          country: nc.country,
          ownerId,
          contact: "",
          email: "",
          address: "",
          vatin: "",
          phone: "",
          website: "",
          notes: `Met at ${event.name}.`,
        },
        actorId
      );
      customerId = created.id;
    }
    let contactId: number | null = null;
    if (input.addPerson) {
      const contact = await createCrmContact(
        customerId,
        {
          name: lead.person_name,
          title: lead.title,
          decisionRole: "other",
          email: lead.email,
          phone: lead.phone,
          notes: [lead.interest && `Interested in: ${lead.interest}`, lead.notes, `Met at ${event.name}.`].filter(Boolean).join("\n"),
          isPrimary: false,
        },
        actorId
      );
      contactId = contact?.id ?? null;
    }
    let opportunityId: number | null = null;
    if (input.opportunity) {
      const opp = await createCrmOpportunity(
        {
          customerId,
          name: input.opportunity.name,
          offering: lead.interest,
          stage: "identified",
          value: input.opportunity.value,
          currency: input.opportunity.currency,
          probability: 10,
          expectedCloseOn: null,
          ownerId,
          source: "exhibition",
          lostReason: "",
          notes: `From ${lead.person_name}${lead.organization ? ` (${lead.organization})` : ""}, met at ${event.name}.`,
        },
        actorId
      );
      if (opp) {
        await query(`UPDATE crm_opportunities SET event_id = $2 WHERE id = $1`, [opp.id, event.id]);
        opportunityId = opp.id;
      }
    }
    await query(
      `UPDATE crm_leads SET status = 'converted', status_changed_at = now(), customer_id = $2, contact_id = $3, opportunity_id = $4,
              updated_at = now()
       WHERE id = $1`,
      [id, customerId, contactId, opportunityId]
    );
    return { result: null, commit: true };
  });
  return getCrmLead(id);
}

// ---- The follow-up reminder (the sweep's "sweep.crm" step) ----

export const CRM_LEAD_REMINDER_FROM = "07:00";

// Leads still New a week after their event ends: one email per person per
// event, to the lead's owner (else the event's owner, else who added it).
// Each lead is claimed first, so overlapping sweeps send one. Returns how
// many emails were sent.
export async function sendCrmLeadReminders(): Promise<number> {
  const { hhmm } = getMuscatNowParts();
  if (hhmm < CRM_LEAD_REMINDER_FROM) return 0;
  const today = todayMuscat();
  const due = await query<{
    id: number;
    event_id: number;
    event_name: string;
    ends_on: string;
    person_name: string;
    organization: string;
    interest: string;
    recipient: number | null;
  }>(
    `SELECT l.id, l.event_id, ev.name AS event_name, ev.ends_on::text AS ends_on, l.person_name, l.organization, l.interest,
            COALESCE(l.owner_id, ev.owner_id, l.created_by) AS recipient
     FROM crm_leads l JOIN crm_events ev ON ev.id = l.event_id
     WHERE l.status = 'new' AND l.reminded_at IS NULL AND ev.ends_on <= $1::date
     ORDER BY l.event_id, lower(l.organization), lower(l.person_name)
     LIMIT 500`,
    [addDays(today, -CRM_LEAD_FOLLOW_UP_DAYS)]
  );
  const groups = new Map<string, typeof due.rows>();
  for (const l of due.rows) {
    const key = `${l.recipient}:${l.event_id}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  let sent = 0;
  for (const leads of groups.values()) {
    const claim = await query<{ id: number }>(
      `UPDATE crm_leads SET reminded_at = now() WHERE id = ANY($1::int[]) AND reminded_at IS NULL AND status = 'new' RETURNING id`,
      [leads.map((l) => l.id)]
    );
    const claimed = new Set(claim.rows.map((r) => r.id));
    const mine = leads.filter((l) => claimed.has(l.id));
    const recipient = leads[0].recipient;
    if (mine.length === 0 || recipient === null) continue;
    const emails = await getEmailsByIds([recipient]);
    if (emails.length === 0) continue;
    const { subject, html } = crmLeadFollowUpEmail({
      eventName: leads[0].event_name,
      endedOn: leads[0].ends_on,
      leads: mine.map((l) => ({ person: l.person_name, organization: l.organization, interest: l.interest })),
    });
    sendMailInBackground({ to: emails, subject, html });
    sent++;
  }
  return sent;
}
