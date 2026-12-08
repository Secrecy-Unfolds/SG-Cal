// Investor & Government Relations, part 4 (0.5.103, docs/erp-v6-roadmap.md):
// requests to government bodies.
//
// The user's answers (2026-12-08, "go"): the accountant records the support
// received and the team links it, as for investments (lib/fundingRounds.ts).
// So Approved with an amount hands the body to Accounting and emails the
// accountant; Received is reached only by linking the support record the
// accountant made; unlinking goes back to Approved. Every stage change is
// kept (government_request_stages).
import { query, withTransaction } from "@/lib/db";
import { approverEmails } from "@/lib/approvals";
import { sendMailInBackground } from "@/lib/mailer";
import { todayMuscat } from "@/lib/time";
import { requestApprovedEmail } from "@/lib/relationsEmailTemplates";
import { RelationConflictError } from "@/lib/relations";
import type { RequestInput, RequestKind, RequestStage, RequestStageChange } from "@/lib/relationsDisplay";

export type LinkedSupport = { id: number; amount: string; currency: string; date: string };

export type RequestRow = {
  id: number;
  org_id: number;
  org_name: string;
  in_accounting: boolean;
  kind: RequestKind;
  title: string;
  reference: string;
  currency: string;
  amount_requested: string | null;
  amount_approved: string | null;
  stage: RequestStage;
  submitted_on: string | null;
  decided_on: string | null;
  decision_notes: string;
  notes: string;
  owner_id: number | null;
  owner_name: string | null;
  support: LinkedSupport | null;
  stage_changed_at: Date;
  created_at: Date;
  history: { from_stage: RequestStage | null; to_stage: RequestStage; changed_at: string; changed_by_name: string | null }[];
};

const REQUEST_SELECT = `
  SELECT g.id, g.org_id, s.name AS org_name, s.in_accounting, g.kind, g.title, g.reference, g.currency,
         g.amount_requested, g.amount_approved, g.stage, g.submitted_on, g.decided_on, g.decision_notes, g.notes,
         g.owner_id, COALESCE(NULLIF(ou.name, ''), ou.username) AS owner_name,
         CASE WHEN gs.id IS NULL THEN NULL ELSE json_build_object('id', gs.id, 'amount', gs.amount::text, 'currency', gs.currency,
           'date', gs.date::text) END AS support,
         g.stage_changed_at, g.created_at,
         COALESCE((SELECT json_agg(json_build_object('from_stage', h.from_stage, 'to_stage', h.to_stage, 'changed_at', h.changed_at,
                    'changed_by_name', COALESCE(NULLIF(hu.name, ''), hu.username)) ORDER BY h.changed_at, h.id)
                   FROM government_request_stages h LEFT JOIN users hu ON hu.id = h.changed_by WHERE h.request_id = g.id), '[]') AS history
  FROM government_requests g
  JOIN relation_orgs o ON o.id = g.org_id
  JOIN government_supporters s ON s.id = o.supporter_id
  LEFT JOIN users ou ON ou.id = g.owner_id
  LEFT JOIN government_support gs ON gs.id = g.support_id
`;

// Open ones first (by stage), then decided ones, newest first.
const REQUEST_ORDER = `array_position(ARRAY['under_review','submitted','preparing','approved','received','rejected']::text[], g.stage), g.updated_at DESC, g.id DESC`;

export async function listRequests(filter: { orgId?: number; stage?: RequestStage | null } = {}): Promise<RequestRow[]> {
  const res = await query<RequestRow>(
    `${REQUEST_SELECT} WHERE ($1::int IS NULL OR g.org_id = $1) AND ($2::text IS NULL OR g.stage = $2) ORDER BY ${REQUEST_ORDER} LIMIT 500`,
    [filter.orgId ?? null, filter.stage ?? null]
  );
  return res.rows;
}

export async function getRequest(id: number): Promise<RequestRow | null> {
  const res = await query<RequestRow>(`${REQUEST_SELECT} WHERE g.id = $1`, [id]);
  return res.rows[0] ?? null;
}

async function recordStage(client: { query: (s: string, p: unknown[]) => Promise<unknown> }, id: number, from: RequestStage | null, to: RequestStage, actorId: number) {
  await client.query(`INSERT INTO government_request_stages (request_id, from_stage, to_stage, changed_by) VALUES ($1, $2, $3, $4)`, [id, from, to, actorId]);
}

async function assertOwner(ownerId: number | null) {
  if (ownerId === null) return;
  const res = await query(`SELECT 1 FROM users WHERE id = $1`, [ownerId]);
  if ((res.rowCount ?? 0) === 0) throw new RelationConflictError("That owner's account no longer exists: reload the page and pick again.");
}

// Only for a government body. With no owner given, the relationship's.
export async function createRequest(orgId: number, input: RequestInput, actorId: number): Promise<RequestRow | null> {
  const org = await query<{ supporter_id: number | null; owner_id: number | null }>(`SELECT supporter_id, owner_id FROM relation_orgs WHERE id = $1`, [orgId]);
  if (!org.rows[0]) return null;
  if (org.rows[0].supporter_id === null) throw new RelationConflictError("Requests are for government bodies; investors go in funding rounds.");
  await assertOwner(input.ownerId);
  const id = await withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO government_requests (org_id, kind, title, reference, currency, amount_requested, notes, owner_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [orgId, input.kind, input.title, input.reference, input.currency, input.amountRequested, input.notes, input.ownerId ?? org.rows[0].owner_id, actorId]
    );
    await recordStage(client, res.rows[0].id, null, "preparing", actorId);
    await client.query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [orgId]);
    return res.rows[0].id;
  });
  return getRequest(id);
}

// The currency can't change once an amount was approved.
export async function updateRequest(id: number, input: RequestInput): Promise<RequestRow | null> {
  const current = await getRequest(id);
  if (!current) return null;
  if (current.currency !== input.currency && current.amount_approved !== null) {
    throw new RelationConflictError(`An amount was approved in ${current.currency}: the currency can't change now.`);
  }
  await assertOwner(input.ownerId);
  await query(
    `UPDATE government_requests SET kind = $2, title = $3, reference = $4, currency = $5, amount_requested = $6, notes = $7, owner_id = $8, updated_at = now()
     WHERE id = $1`,
    [id, input.kind, input.title, input.reference, input.currency, input.amountRequested, input.notes, input.ownerId]
  );
  return getRequest(id);
}

// Refused while its support record is linked. Its obligations go with it.
export async function deleteRequest(id: number): Promise<boolean> {
  const current = await getRequest(id);
  if (!current) return false;
  if (current.support) throw new RelationConflictError("Its support record is linked: unlink it first.");
  await query(`DELETE FROM government_requests WHERE id = $1`, [id]);
  return true;
}

// Any stage but Received (linkSupport's). Approved with an amount hands the
// body to Accounting and emails the accountant.
export async function changeRequestStage(id: number, change: RequestStageChange, actor: { id: number; name: string }): Promise<RequestRow | null> {
  const current = await getRequest(id);
  if (!current) return null;
  if (change.stage === "received") throw new RelationConflictError("Received comes from linking the support record Accounting made.");
  if (current.stage === "received") throw new RelationConflictError("Its support record is linked: unlink it first to change the stage.");
  if (current.stage === change.stage) return current;
  const today = todayMuscat();
  const approving = change.stage === "approved";
  const deciding = approving || change.stage === "rejected";
  const approved = approving ? change.amountApproved ?? (current.amount_approved === null ? null : Number(current.amount_approved)) : null;
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE government_requests SET stage = $2, stage_changed_at = now(), updated_at = now(),
         submitted_on = CASE WHEN $2 = 'submitted' THEN COALESCE($3::date, submitted_on, $6::date) ELSE submitted_on END,
         decided_on = CASE WHEN $7 THEN COALESCE($4::date, $6::date) ELSE decided_on END,
         amount_approved = CASE WHEN $2 = 'approved' THEN $5::numeric ELSE amount_approved END,
         decision_notes = CASE WHEN $7 THEN $8 ELSE decision_notes END
       WHERE id = $1`,
      [id, change.stage, change.submittedOn, change.decidedOn, approved, today, deciding, change.decisionNotes]
    );
    await recordStage(client, id, current.stage, change.stage, actor.id);
    if (approving && approved !== null) {
      await client.query(`UPDATE government_supporters SET in_accounting = true WHERE id = (SELECT supporter_id FROM relation_orgs WHERE id = $1)`, [current.org_id]);
    }
    await client.query(`UPDATE relation_orgs SET updated_at = now() WHERE id = $1`, [current.org_id]);
  });
  const updated = await getRequest(id);
  if (approving && approved !== null && updated) {
    const to = await approverEmails({ kind: "accountant", approverId: null });
    if (to.length > 0) {
      const { subject, html } = requestApprovedEmail({
        bodyName: updated.org_name,
        title: updated.title,
        amount: updated.amount_approved ?? "0",
        currency: updated.currency,
        decidedOn: updated.decided_on ?? today,
        byName: actor.name,
      });
      sendMailInBackground({ to, subject, html });
    }
  }
  return updated;
}

// The body's support records in Accounting that no other request links
// (and this request's own), newest first.
export async function listLinkableSupport(requestId: number): Promise<LinkedSupport[] | null> {
  const req = await query<{ supporter_id: number }>(
    `SELECT o.supporter_id FROM government_requests g JOIN relation_orgs o ON o.id = g.org_id WHERE g.id = $1`,
    [requestId]
  );
  if (!req.rows[0]) return null;
  const res = await query<LinkedSupport>(
    `SELECT gs.id, gs.amount::text AS amount, gs.currency, gs.date::text AS date FROM government_support gs
     WHERE gs.supporter_id = $1 AND NOT EXISTS (SELECT 1 FROM government_requests g WHERE g.support_id = gs.id AND g.id <> $2)
     ORDER BY gs.date DESC, gs.id DESC`,
    [req.rows[0].supporter_id, requestId]
  );
  return res.rows;
}

// Links the support record: the request becomes Received.
export async function linkSupport(requestId: number, supportId: number, actorId: number): Promise<RequestRow | null> {
  const current = await getRequest(requestId);
  if (!current) return null;
  const linkable = await listLinkableSupport(requestId);
  const s = linkable?.find((x) => x.id === supportId);
  if (!s) throw new RelationConflictError("That support record isn't this body's, or another request already has it: reload and pick again.");
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE government_requests SET support_id = $2, stage = 'received', stage_changed_at = now(), updated_at = now(),
         amount_approved = COALESCE(amount_approved, CASE WHEN $3::text = currency THEN $4::numeric END),
         decided_on = COALESCE(decided_on, $5::date)
       WHERE id = $1`,
      [requestId, supportId, s.currency, s.amount, s.date]
    );
    if (current.stage !== "received") await recordStage(client, requestId, current.stage, "received", actorId);
  });
  return getRequest(requestId);
}

// Back to Approved; the support record stays in Accounting.
export async function unlinkSupport(requestId: number, actorId: number): Promise<RequestRow | null> {
  const current = await getRequest(requestId);
  if (!current) return null;
  if (current.stage !== "received" && !current.support) return current;
  await withTransaction(async (client) => {
    await client.query(`UPDATE government_requests SET support_id = NULL, stage = 'approved', stage_changed_at = now(), updated_at = now() WHERE id = $1`, [
      requestId,
    ]);
    await recordStage(client, requestId, current.stage, "approved", actorId);
  });
  return getRequest(requestId);
}
