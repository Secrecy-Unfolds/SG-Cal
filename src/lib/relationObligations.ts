// Investor & Government Relations, part 4 (0.5.103, docs/erp-v6-roadmap.md,
// item 8): what we owe in return for support or investment. A report, a
// milestone or a condition, with a due date, on an investor or a government
// body, optionally tied to one request or one place in a funding round.
//
// It's for its owner, else the relationship owner, else whoever added it:
// theirs on the Follow-ups section, and theirs the reminder emails (a week
// ahead and on the day, from 7:00 Muscat, until it's marked done).
import { query } from "@/lib/db";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { getMuscatNowParts, todayMuscat } from "@/lib/time";
import { obligationDueEmail } from "@/lib/relationsEmailTemplates";
import { RelationConflictError } from "@/lib/relations";
import { FOLLOW_UP_REMINDER_FROM } from "@/lib/relationInteractions";
import { OBLIGATION_EARLY_DAYS, RELATION_KIND_LABELS, type ObligationInput, type ObligationKind, type RelationKind } from "@/lib/relationsDisplay";

export type ObligationRow = {
  id: number;
  org_id: number;
  org_name: string;
  org_kind: RelationKind;
  request_id: number | null;
  request_title: string | null;
  round_investor_id: number | null;
  round_id: number | null;
  round_name: string | null;
  kind: ObligationKind;
  title: string;
  details: string;
  due_on: string | null;
  owner_id: number | null;
  for_user_id: number | null;
  for_name: string | null;
  done_at: Date | null;
  done_by_name: string | null;
  created_at: Date;
};

const OBLIGATION_SELECT = `
  SELECT b.id, b.org_id, COALESCE(inv.name, s.name) AS org_name,
         CASE WHEN o.investor_id IS NOT NULL THEN 'investor' ELSE 'government' END AS org_kind,
         b.request_id, g.title AS request_title, b.round_investor_id, ri.round_id, r.name AS round_name,
         b.kind, b.title, b.details, b.due_on, b.owner_id,
         COALESCE(b.owner_id, o.owner_id, b.created_by) AS for_user_id,
         COALESCE(NULLIF(fu.name, ''), fu.username) AS for_name,
         b.done_at, COALESCE(NULLIF(du.name, ''), du.username) AS done_by_name, b.created_at
  FROM relation_obligations b
  JOIN relation_orgs o ON o.id = b.org_id
  LEFT JOIN investors inv ON inv.id = o.investor_id
  LEFT JOIN government_supporters s ON s.id = o.supporter_id
  LEFT JOIN government_requests g ON g.id = b.request_id
  LEFT JOIN round_investors ri ON ri.id = b.round_investor_id
  LEFT JOIN funding_rounds r ON r.id = ri.round_id
  LEFT JOIN users fu ON fu.id = COALESCE(b.owner_id, o.owner_id, b.created_by)
  LEFT JOIN users du ON du.id = b.done_by
`;

// Open ones first, soonest due first (no date last), then done ones.
const ORDER = `(b.done_at IS NOT NULL), b.due_on NULLS LAST, b.id`;

export async function listObligationsForOrg(orgId: number): Promise<ObligationRow[]> {
  return (await query<ObligationRow>(`${OBLIGATION_SELECT} WHERE b.org_id = $1 ORDER BY ${ORDER}`, [orgId])).rows;
}

export async function listObligationsForRequest(requestId: number): Promise<ObligationRow[]> {
  return (await query<ObligationRow>(`${OBLIGATION_SELECT} WHERE b.request_id = $1 ORDER BY ${ORDER}`, [requestId])).rows;
}

// Every open one with a due date, for the Follow-ups section.
export async function listOpenObligations(): Promise<ObligationRow[]> {
  return (await query<ObligationRow>(`${OBLIGATION_SELECT} WHERE b.done_at IS NULL AND b.due_on IS NOT NULL ORDER BY b.due_on, b.id LIMIT 500`)).rows;
}

export async function getObligation(id: number): Promise<ObligationRow | null> {
  return (await query<ObligationRow>(`${OBLIGATION_SELECT} WHERE b.id = $1`, [id])).rows[0] ?? null;
}

// The request or round place must be this organization's; the owner must
// have an account.
async function assertLinks(orgId: number, input: ObligationInput) {
  if (input.requestId !== null) {
    const r = await query(`SELECT 1 FROM government_requests WHERE id = $1 AND org_id = $2`, [input.requestId, orgId]);
    if ((r.rowCount ?? 0) === 0) throw new RelationConflictError("That request isn't this body's, or it was deleted: reload and pick again.");
  }
  if (input.roundInvestorId !== null) {
    const r = await query(`SELECT 1 FROM round_investors WHERE id = $1 AND org_id = $2`, [input.roundInvestorId, orgId]);
    if ((r.rowCount ?? 0) === 0) throw new RelationConflictError("That funding round place isn't this investor's, or it was removed: reload and pick again.");
  }
  if (input.ownerId !== null) {
    const r = await query(`SELECT 1 FROM users WHERE id = $1`, [input.ownerId]);
    if ((r.rowCount ?? 0) === 0) throw new RelationConflictError("That owner's account no longer exists: reload the page and pick again.");
  }
}

export async function createObligation(orgId: number, input: ObligationInput, actorId: number): Promise<ObligationRow | null> {
  const org = await query(`SELECT 1 FROM relation_orgs WHERE id = $1`, [orgId]);
  if ((org.rowCount ?? 0) === 0) return null;
  await assertLinks(orgId, input);
  const res = await query<{ id: number }>(
    `INSERT INTO relation_obligations (org_id, request_id, round_investor_id, kind, title, details, due_on, owner_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [orgId, input.requestId, input.roundInvestorId, input.kind, input.title, input.details, input.dueOn, input.ownerId, actorId]
  );
  await query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [orgId]);
  return getObligation(res.rows[0].id);
}

// A new due date is reminded again.
export async function updateObligation(id: number, input: ObligationInput): Promise<ObligationRow | null> {
  const current = await getObligation(id);
  if (!current) return null;
  await assertLinks(current.org_id, input);
  await query(
    `UPDATE relation_obligations SET request_id = $2, round_investor_id = $3, kind = $4, title = $5, details = $6, owner_id = $8,
       early_reminded_at = CASE WHEN due_on IS DISTINCT FROM $7::date THEN NULL ELSE early_reminded_at END,
       due_reminded_at = CASE WHEN due_on IS DISTINCT FROM $7::date THEN NULL ELSE due_reminded_at END,
       due_on = $7, updated_at = now()
     WHERE id = $1`,
    [id, input.requestId, input.roundInvestorId, input.kind, input.title, input.details, input.dueOn, input.ownerId]
  );
  return getObligation(id);
}

export async function setObligationDone(id: number, done: boolean, actorId: number): Promise<ObligationRow | null> {
  const res = await query(
    `UPDATE relation_obligations SET done_at = CASE WHEN $2 THEN COALESCE(done_at, now()) ELSE NULL END,
       done_by = CASE WHEN $2 THEN COALESCE(done_by, $3) ELSE NULL END, updated_at = now()
     WHERE id = $1`,
    [id, done, actorId]
  );
  return (res.rowCount ?? 0) > 0 ? getObligation(id) : null;
}

export async function deleteObligation(id: number): Promise<boolean> {
  const res = await query(`DELETE FROM relation_obligations WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// The sweep's "sweep.relations" step, with the follow-ups: a week ahead
// ("early", skipped when it's already due) and on the day ("due", also for
// one already overdue when first seen). Each is claimed before it's sent.
export async function sendObligationReminders(): Promise<number> {
  if (getMuscatNowParts().hhmm < FOLLOW_UP_REMINDER_FROM) return 0;
  const today = todayMuscat();
  let sent = 0;
  for (const phase of ["due", "early"] as const) {
    const due = await query<ObligationRow>(
      phase === "due"
        ? `${OBLIGATION_SELECT} WHERE b.done_at IS NULL AND b.due_on <= $1::date AND b.due_reminded_at IS NULL ORDER BY b.due_on, b.id LIMIT 200`
        : `${OBLIGATION_SELECT} WHERE b.done_at IS NULL AND b.due_on > $1::date AND b.due_on <= $1::date + $2::int AND b.early_reminded_at IS NULL ORDER BY b.due_on, b.id LIMIT 200`,
      phase === "due" ? [today] : [today, OBLIGATION_EARLY_DAYS]
    );
    const column = phase === "due" ? "due_reminded_at" : "early_reminded_at";
    for (const b of due.rows) {
      // A due one doesn't also get the week-ahead email later.
      const claim = await query(
        `UPDATE relation_obligations SET ${column} = now()${phase === "due" ? ", early_reminded_at = COALESCE(early_reminded_at, now())" : ""}
         WHERE id = $1 AND ${column} IS NULL`,
        [b.id]
      );
      if ((claim.rowCount ?? 0) === 0 || b.for_user_id === null || b.due_on === null) continue;
      const emails = await getEmailsByIds([b.for_user_id]);
      if (emails.length === 0) continue;
      const { subject, html } = obligationDueEmail({
        orgName: b.org_name,
        orgKindLabel: RELATION_KIND_LABELS[b.org_kind],
        kind: b.kind,
        title: b.title,
        about: b.request_title ?? (b.round_name ? `${b.round_name} round` : null),
        dueOn: b.due_on,
        phase: phase === "early" ? "soon" : b.due_on < today ? "overdue" : "today",
      });
      sendMailInBackground({ to: emails, subject, html });
      sent++;
    }
  }
  return sent;
}
