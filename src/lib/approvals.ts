import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { getReportsTo, loadOrgSnapshot } from "@/lib/orgHierarchy";
import { inClosedPeriodSql } from "@/lib/periodClosing";
import { moduleLevel } from "@/lib/orgModules";
import {
  DEFAULT_APPROVAL_RULE,
  canDecideStep,
  plannedSteps,
  type ApprovalDocType,
  type ApprovalRule,
  type PlannedStep,
  type StepKind,
} from "@/lib/approvalsDisplay";

// Approvals (0.5.88, F6 phase b): the steps a document needs, who decides
// them, and the queue each person sees. Expenses first
// (lib/accounting.ts createTransaction plans them; the last approval
// approves the expense through decideTransaction).

export type ApprovalStepRow = {
  id: number;
  document_type: ApprovalDocType;
  document_id: number;
  step_no: number;
  kind: StepKind;
  approver_id: number | null;
  approver_username: string | null;
  status: "waiting" | "approved" | "rejected" | "cancelled";
  comment: string;
  decided_by_username: string | null;
  decided_at: Date | null;
};

const settingKey = (doc: ApprovalDocType, step: StepKind) => `approval_${doc}_${step}_above`;

// The thresholds, from Settings; a missing one is the default, "none" is
// never.
export async function getApprovalRule(doc: ApprovalDocType): Promise<ApprovalRule> {
  const res = await query<{ key: string; value: string }>(`SELECT key, value FROM app_settings WHERE key = ANY($1::text[])`, [
    [settingKey(doc, "manager"), settingKey(doc, "executive")],
  ]);
  const read = (step: StepKind): number | null => {
    const v = res.rows.find((r) => r.key === settingKey(doc, step))?.value;
    if (v === undefined) return step === "manager" ? DEFAULT_APPROVAL_RULE.managerAbove : DEFAULT_APPROVAL_RULE.executiveAbove;
    if (v === "none") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  return { managerAbove: read("manager"), executiveAbove: read("executive") };
}

export async function setApprovalRule(doc: ApprovalDocType, rule: ApprovalRule): Promise<void> {
  for (const [step, value] of [
    ["manager", rule.managerAbove],
    ["executive", rule.executiveAbove],
  ] as const) {
    await query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [settingKey(doc, step), value === null ? "none" : String(value)]
    );
  }
}

// The steps a document by `creator` needs for an amount in the base
// currency (null: no rate, so above every threshold).
// 0.5.89: `verify` (a staff entry, below Admin level) adds the
// accountant's check at the end.
export async function planSteps(
  doc: ApprovalDocType,
  creator: { id: number; isSuperAdmin: boolean; verify?: boolean },
  amountBase: number | null
): Promise<PlannedStep[]> {
  if (creator.isSuperAdmin) return [];
  const [rule, snapshot] = await Promise.all([getApprovalRule(doc), loadOrgSnapshot()]);
  const ceoId = [...snapshot.people.values()].find((p) => p.titleKey === "ceo")?.id ?? null;
  return plannedSteps({
    amountBase,
    rule,
    creatorIsSuperAdmin: false,
    managerId: getReportsTo(snapshot, creator.id),
    ceoId,
    creatorId: creator.id,
    verify: creator.verify,
  });
}

export async function insertSteps(client: PoolClient, doc: ApprovalDocType, documentId: number, steps: PlannedStep[]): Promise<void> {
  for (const [i, s] of steps.entries()) {
    await client.query(
      `INSERT INTO approval_steps (document_type, document_id, step_no, kind, approver_id) VALUES ($1, $2, $3, $4, $5)`,
      [doc, documentId, i + 1, s.kind, s.approverId]
    );
  }
}

const STEP_SELECT = `
  SELECT s.id, s.document_type, s.document_id, s.step_no, s.kind, s.approver_id, au.username AS approver_username,
         s.status, s.comment, s.decided_by_username, s.decided_at
  FROM approval_steps s LEFT JOIN users au ON au.id = s.approver_id`;

export async function stepsFor(doc: ApprovalDocType, documentIds: number[]): Promise<ApprovalStepRow[]> {
  if (documentIds.length === 0) return [];
  const res = await query<ApprovalStepRow>(`${STEP_SELECT} WHERE s.document_type = $1 AND s.document_id = ANY($2::int[]) ORDER BY s.document_id, s.step_no`, [
    doc,
    documentIds,
  ]);
  return res.rows;
}

// Who `userId` is, for deciding steps.
export async function approverIdentity(
  session: { uid: number; role: string }
): Promise<{ id: number; isSuperAdmin: boolean; isCeo: boolean; isAccountant: boolean }> {
  const res = await query<{ title_key: string | null }>(
    `SELECT jt.structural_key AS title_key FROM employee_details ed LEFT JOIN job_titles jt ON jt.id = ed.job_title_id WHERE ed.user_id = $1`,
    [session.uid]
  );
  // 0.5.89: the accountant is anyone with Approve on Accounting (the user,
  // 2026-12-06), Admin-level included.
  const accounting = await moduleLevel(session as { uid: number; role: "user" | "admin" | "super_admin" }, "accounting");
  return { id: session.uid, isSuperAdmin: session.role === "super_admin", isCeo: res.rows[0]?.title_key === "ceo", isAccountant: accounting === "approve" };
}

export type ApprovalQueueItem = {
  step: ApprovalStepRow;
  expense: {
    id: number;
    date: string;
    description: string;
    category: string;
    amount: string;
    vat_amount: string | null;
    taxable: boolean;
    currency: string;
    created_by_username: string | null;
  };
};

// The steps waiting for this person now: each document's first waiting
// step, if they may decide it.
export async function approvalQueue(session: { uid: number; role: string }): Promise<ApprovalQueueItem[]> {
  const viewer = await approverIdentity(session);
  const res = await query<ApprovalStepRow & {
    e_date: string;
    e_description: string;
    e_category: string;
    e_amount: string;
    e_vat_amount: string | null;
    e_taxable: boolean;
    e_currency: string;
    e_created_by: number | null;
    e_created_by_username: string | null;
  }>(
    `SELECT s.id, s.document_type, s.document_id, s.step_no, s.kind, s.approver_id, au.username AS approver_username,
            s.status, s.comment, s.decided_by_username, s.decided_at,
            t.date::text AS e_date, t.description AS e_description, t.category AS e_category, t.amount AS e_amount,
            t.vat_amount AS e_vat_amount, t.taxable AS e_taxable, t.currency AS e_currency,
            t.created_by AS e_created_by, cu.username AS e_created_by_username
     FROM approval_steps s
     LEFT JOIN users au ON au.id = s.approver_id
     JOIN accounting_transactions t ON s.document_type = 'expense' AND t.id = s.document_id AND t.status = 'pending'
     LEFT JOIN users cu ON cu.id = t.created_by
     WHERE s.status = 'waiting'
       AND NOT EXISTS (SELECT 1 FROM approval_steps p WHERE p.document_type = s.document_type AND p.document_id = s.document_id
                       AND p.status = 'waiting' AND p.step_no < s.step_no)
     ORDER BY t.date, s.id`
  );
  return res.rows
    .filter((r) => canDecideStep({ kind: r.kind, approverId: r.approver_id }, viewer, r.e_created_by))
    .map((r) => ({
      step: {
        id: r.id,
        document_type: r.document_type,
        document_id: r.document_id,
        step_no: r.step_no,
        kind: r.kind,
        approver_id: r.approver_id,
        approver_username: r.approver_username,
        status: r.status,
        comment: r.comment,
        decided_by_username: r.decided_by_username,
        decided_at: r.decided_at,
      },
      expense: {
        id: r.document_id,
        date: r.e_date,
        description: r.e_description,
        category: r.e_category,
        amount: r.e_amount,
        vat_amount: r.e_vat_amount,
        taxable: r.e_taxable,
        currency: r.e_currency,
        created_by_username: r.e_created_by_username,
      },
    }));
}

export type DecideOutcome =
  | { ok: true; final: "approved" | "rejected" | null; documentId: number; next: { kind: StepKind; approverId: number | null } | null }
  | { ok: false; status: 403 | 404 | 409; error: string };

// Decides one step. Rejecting rejects the document and cancels the rest;
// approving the last step approves it (the caller then runs
// decideTransaction, which posts it). One transaction holding the step's
// and the document's row locks, so two decisions can't both land.
export async function decideStep(
  stepId: number,
  decision: "approve" | "reject",
  comment: string,
  session: { uid: number; role: string; username: string }
): Promise<DecideOutcome> {
  const viewer = await approverIdentity(session);
  return withTransaction(async (client): Promise<DecideOutcome> => {
    const s = await client.query<ApprovalStepRow>(`SELECT * FROM approval_steps WHERE id = $1 FOR UPDATE`, [stepId]);
    const step = s.rows[0];
    if (!step) return { ok: false, status: 404, error: "That approval no longer exists" };
    if (step.status !== "waiting") return { ok: false, status: 409, error: "That step is already decided" };
    const earlier = await client.query(
      `SELECT 1 FROM approval_steps WHERE document_type = $1 AND document_id = $2 AND status = 'waiting' AND step_no < $3`,
      [step.document_type, step.document_id, step.step_no]
    );
    if (earlier.rows.length > 0) return { ok: false, status: 409, error: "An earlier step has to be decided first" };
    const d = await client.query<{ status: string; created_by: number | null; in_closed: boolean }>(
      `SELECT t.status, t.created_by, ${inClosedPeriodSql("t")} AS in_closed FROM accounting_transactions t WHERE t.id = $1 FOR UPDATE`,
      [step.document_id]
    );
    const doc = d.rows[0];
    if (!doc) return { ok: false, status: 404, error: "That expense no longer exists" };
    if (doc.status !== "pending") return { ok: false, status: 409, error: "That expense is already decided" };
    if (!canDecideStep({ kind: step.kind, approverId: step.approver_id }, viewer, doc.created_by)) {
      return { ok: false, status: 403, error: "This step isn't yours to decide" };
    }
    const rest = await client.query<{ kind: StepKind; approver_id: number | null }>(
      `SELECT kind, approver_id FROM approval_steps WHERE document_type = $1 AND document_id = $2 AND status = 'waiting' AND step_no > $3 ORDER BY step_no`,
      [step.document_type, step.document_id, step.step_no]
    );
    if (decision === "approve" && rest.rows.length === 0 && doc.in_closed) {
      return {
        ok: false,
        status: 409,
        error: 'This expense is dated in a closed period, so it can\'t be approved. Reject it, then use "Move to open period" to decide it again.',
      };
    }
    await client.query(
      `UPDATE approval_steps SET status = $1, comment = $2, decided_by = $3, decided_by_username = $4, decided_at = now() WHERE id = $5`,
      [decision === "approve" ? "approved" : "rejected", comment.slice(0, 500), session.uid, session.username, stepId]
    );
    if (decision === "reject") {
      await client.query(
        `UPDATE approval_steps SET status = 'cancelled' WHERE document_type = $1 AND document_id = $2 AND status = 'waiting'`,
        [step.document_type, step.document_id]
      );
      return { ok: true, final: "rejected", documentId: step.document_id, next: null };
    }
    const next = rest.rows[0] ? { kind: rest.rows[0].kind, approverId: rest.rows[0].approver_id } : null;
    return { ok: true, final: next ? null : "approved", documentId: step.document_id, next };
  });
}

// The waiting steps of a document decided another way (the Super Admin
// deciding it directly, or it being deleted) are cancelled.
export async function cancelWaitingSteps(doc: ApprovalDocType, documentId: number, note: string): Promise<void> {
  await query(
    `UPDATE approval_steps SET status = 'cancelled', comment = CASE WHEN comment = '' THEN $3 ELSE comment END
     WHERE document_type = $1 AND document_id = $2 AND status = 'waiting'`,
    [doc, documentId, note.slice(0, 500)]
  );
}

// Who to tell that a step is waiting: the manager; the CEO and the Super
// Admins; or, for the accountant's check, everyone with Approve on
// Accounting (their Department's or their own grant), else the Super Admins.
export async function approverEmails(step: { kind: StepKind; approverId: number | null }): Promise<string[]> {
  if (step.kind === "accountant") {
    const acc = await query<{ email: string }>(
      `SELECT DISTINCT u.email FROM users u
       WHERE u.role = 'user' AND (
         EXISTS (SELECT 1 FROM user_module_grants g WHERE g.user_id = u.id AND g.module_key = 'accounting' AND g.level = 'approve')
         OR EXISTS (SELECT 1 FROM employee_details ed JOIN department_modules dm ON dm.department_id = ed.department_id
                    WHERE ed.user_id = u.id AND dm.module_key = 'accounting' AND dm.level = 'approve')
         OR EXISTS (SELECT 1 FROM departments d JOIN department_modules dm ON dm.department_id = d.id
                    WHERE d.director_id = u.id AND dm.module_key = 'accounting' AND dm.level = 'approve'))`
    );
    const list = acc.rows.map((r) => r.email).filter(Boolean);
    if (list.length > 0) return list;
    const sa = await query<{ email: string }>(`SELECT email FROM users WHERE role = 'super_admin'`);
    return sa.rows.map((r) => r.email).filter(Boolean);
  }
  const res =
    step.kind === "manager" && step.approverId !== null
      ? await query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [step.approverId])
      : await query<{ email: string }>(
          `SELECT u.email FROM users u
           LEFT JOIN employee_details ed ON ed.user_id = u.id
           LEFT JOIN job_titles jt ON jt.id = ed.job_title_id
           WHERE u.role = 'super_admin' OR jt.structural_key = 'ceo'`
        );
  return [...new Set(res.rows.map((r) => r.email).filter(Boolean))];
}
