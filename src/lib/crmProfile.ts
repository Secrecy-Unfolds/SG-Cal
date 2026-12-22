// Customer Relations item 8 (0.5.120, docs/erp-v6-roadmap.md "The user's list
// of 2026-12-15", item 3 → 8): the customer's profile, what to offer and
// when. Their budget cycle and operating areas (on crm_accounts), their
// fleet and assets (crm_assets) and their mission needs (crm_needs); the
// Sales Dashboard's "what to offer and when" list; and the budget-window
// reminder to the account owner (the sweep's "sweep.crm" step). The labels,
// checks and the working-out are lib/crmProfileDisplay.ts.
import { query } from "@/lib/db";
import { CrmConflictError } from "@/lib/crm";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { getMuscatNowParts, todayMuscat } from "@/lib/time";
import { crmBudgetWindowEmail } from "@/lib/crmEmailTemplates";
import {
  budgetReminderDue,
  crmOfferAgenda,
  type CrmAgendaAccount,
  type CrmAgendaAsset,
  type CrmAgendaNeed,
  type CrmAssetInput,
  type CrmAssetType,
  type CrmNeedInput,
  type CrmNeedPriority,
  type CrmOfferAgenda,
  type CrmProfileInput,
} from "@/lib/crmProfileDisplay";
import type { CrmStage } from "@/lib/crmDisplay";

// ---- The budget cycle and operating areas ----

// False when the customer is gone.
export async function updateCrmProfile(customerId: number, input: CrmProfileInput): Promise<boolean> {
  const res = await query(
    `UPDATE crm_accounts
        SET fiscal_year_start_month = $2, budget_prep_month = $3, budget_approval_month = $4, budget_notes = $5,
            operating_areas = $6::text[], updated_at = now()
      WHERE customer_id = $1`,
    [customerId, input.fiscalYearStartMonth, input.budgetPrepMonth, input.budgetApprovalMonth, input.budgetNotes, input.operatingAreas]
  );
  return (res.rowCount ?? 0) > 0;
}

// ---- The fleet and assets ----

export type CrmAssetRow = {
  id: number;
  customer_id: number;
  asset_type: CrmAssetType;
  model: string;
  quantity: number;
  maker: string;
  is_ours: boolean;
  in_service_year: number | null;
  replacement_year: number | null;
  notes: string;
  created_at: Date;
};

const ASSET_COLUMNS = "id, customer_id, asset_type, model, quantity, maker, is_ours, in_service_year, replacement_year, notes, created_at";

// By type, then the soonest replacement.
export async function listCrmAssets(customerId: number): Promise<CrmAssetRow[]> {
  const res = await query<CrmAssetRow>(
    `SELECT ${ASSET_COLUMNS} FROM crm_assets WHERE customer_id = $1
     ORDER BY asset_type, replacement_year NULLS LAST, lower(model), id`,
    [customerId]
  );
  return res.rows;
}

async function customerExists(customerId: number): Promise<boolean> {
  return ((await query(`SELECT 1 FROM crm_accounts WHERE customer_id = $1`, [customerId])).rowCount ?? 0) > 0;
}

// Null when the customer is gone.
export async function createCrmAsset(customerId: number, input: CrmAssetInput, createdBy: number): Promise<CrmAssetRow | null> {
  if (!(await customerExists(customerId))) return null;
  const res = await query<CrmAssetRow>(
    `INSERT INTO crm_assets (customer_id, asset_type, model, quantity, maker, is_ours, in_service_year, replacement_year, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${ASSET_COLUMNS}`,
    [customerId, input.assetType, input.model, input.quantity, input.maker, input.isOurs, input.inServiceYear, input.replacementYear, input.notes, createdBy]
  );
  return res.rows[0];
}

export async function updateCrmAsset(id: number, input: CrmAssetInput): Promise<CrmAssetRow | null> {
  const res = await query<CrmAssetRow>(
    `UPDATE crm_assets
        SET asset_type = $2, model = $3, quantity = $4, maker = $5, is_ours = $6, in_service_year = $7, replacement_year = $8,
            notes = $9, updated_at = now()
      WHERE id = $1 RETURNING ${ASSET_COLUMNS}`,
    [id, input.assetType, input.model, input.quantity, input.maker, input.isOurs, input.inServiceYear, input.replacementYear, input.notes]
  );
  return res.rows[0] ?? null;
}

export async function deleteCrmAsset(id: number): Promise<boolean> {
  return ((await query(`DELETE FROM crm_assets WHERE id = $1`, [id])).rowCount ?? 0) > 0;
}

// ---- The mission needs ----

export type CrmNeedRow = {
  id: number;
  customer_id: number;
  need: string;
  priority: CrmNeedPriority;
  opportunity_id: number | null;
  opportunity_name: string | null;
  opportunity_stage: CrmStage | null;
  notes: string;
  created_at: Date;
};

const NEED_SELECT = `
  SELECT n.id, n.customer_id, n.need, n.priority, n.opportunity_id, o.name AS opportunity_name, o.stage AS opportunity_stage,
         n.notes, n.created_at
  FROM crm_needs n
  LEFT JOIN crm_opportunities o ON o.id = n.opportunity_id
`;

// High priority first, then the oldest.
export async function listCrmNeeds(customerId: number): Promise<CrmNeedRow[]> {
  const res = await query<CrmNeedRow>(
    `${NEED_SELECT} WHERE n.customer_id = $1
     ORDER BY CASE n.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, n.created_at, n.id`,
    [customerId]
  );
  return res.rows;
}

async function getCrmNeed(id: number): Promise<CrmNeedRow | null> {
  const res = await query<CrmNeedRow>(`${NEED_SELECT} WHERE n.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// The opportunity that answers a need must be this customer's.
async function assertOpportunityOf(customerId: number, opportunityId: number | null): Promise<void> {
  if (opportunityId === null) return;
  const res = await query(`SELECT 1 FROM crm_opportunities WHERE id = $1 AND customer_id = $2`, [opportunityId, customerId]);
  if ((res.rowCount ?? 0) === 0) throw new CrmConflictError("That opportunity isn't this customer's (or was deleted); choose another");
}

// Null when the customer is gone.
export async function createCrmNeed(customerId: number, input: CrmNeedInput, createdBy: number): Promise<CrmNeedRow | null> {
  if (!(await customerExists(customerId))) return null;
  await assertOpportunityOf(customerId, input.opportunityId);
  const res = await query<{ id: number }>(
    `INSERT INTO crm_needs (customer_id, need, priority, opportunity_id, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [customerId, input.need, input.priority, input.opportunityId, input.notes, createdBy]
  );
  return getCrmNeed(res.rows[0].id);
}

export async function updateCrmNeed(id: number, input: CrmNeedInput): Promise<CrmNeedRow | null> {
  const current = await getCrmNeed(id);
  if (!current) return null;
  await assertOpportunityOf(current.customer_id, input.opportunityId);
  await query(
    `UPDATE crm_needs SET need = $2, priority = $3, opportunity_id = $4, notes = $5, updated_at = now() WHERE id = $1`,
    [id, input.need, input.priority, input.opportunityId, input.notes]
  );
  return getCrmNeed(id);
}

export async function deleteCrmNeed(id: number): Promise<boolean> {
  return ((await query(`DELETE FROM crm_needs WHERE id = $1`, [id])).rowCount ?? 0) > 0;
}

// ---- What to offer and when (the Sales Dashboard) ----

// Read roughly here; crmOfferAgenda decides exactly what's listed.
export async function listCrmOfferAgenda(today = todayMuscat()): Promise<CrmOfferAgenda> {
  const thisYear = Number(today.slice(0, 4));
  const [accounts, assets, needs] = await Promise.all([
    query<CrmAgendaAccount>(
      `SELECT c.id AS customer_id, c.name AS customer_name, COALESCE(NULLIF(u.name, ''), u.username) AS owner_name,
              a.budget_prep_month, a.budget_approval_month
       FROM crm_accounts a JOIN customers c ON c.id = a.customer_id LEFT JOIN users u ON u.id = a.owner_id
       WHERE a.budget_prep_month IS NOT NULL`
    ),
    query<CrmAgendaAsset>(
      `SELECT x.id, x.customer_id, c.name AS customer_name, x.asset_type, x.model, x.quantity, x.maker, x.is_ours, x.replacement_year
       FROM crm_assets x JOIN customers c ON c.id = x.customer_id
       WHERE x.replacement_year IS NOT NULL AND x.replacement_year <= $1`,
      [thisYear + 2]
    ),
    query<CrmAgendaNeed>(
      `SELECT n.id, n.customer_id, c.name AS customer_name, n.need, n.priority, n.opportunity_id, o.name AS opportunity_name,
              o.stage AS opportunity_stage
       FROM crm_needs n JOIN customers c ON c.id = n.customer_id LEFT JOIN crm_opportunities o ON o.id = n.opportunity_id
       WHERE n.opportunity_id IS NULL OR o.stage = 'lost'`
    ),
  ]);
  return crmOfferAgenda({ accounts: accounts.rows, assets: assets.rows, needs: needs.rows }, today);
}

// ---- The budget-window reminder (the sweep's "sweep.crm" step) ----

// From this Muscat time, like the follow-up reminders.
export const CRM_BUDGET_REMINDER_FROM = "07:00";

// Emails each account owner whose customer prepares its budget within 8
// weeks, once per window (the claim makes two overlapping sweeps send one).
// Returns how many were sent.
export async function sendCrmBudgetReminders(): Promise<number> {
  const { hhmm } = getMuscatNowParts();
  if (hhmm < CRM_BUDGET_REMINDER_FROM) return 0;
  const today = todayMuscat();
  const rows = await query<{
    customer_id: number;
    customer_name: string;
    owner_id: number;
    fiscal_year_start_month: number | null;
    budget_prep_month: number;
    budget_approval_month: number | null;
    budget_notes: string;
    budget_reminded_for: string | null;
  }>(
    `SELECT a.customer_id, c.name AS customer_name, a.owner_id, a.fiscal_year_start_month, a.budget_prep_month,
            a.budget_approval_month, a.budget_notes, a.budget_reminded_for::text AS budget_reminded_for
     FROM crm_accounts a JOIN customers c ON c.id = a.customer_id
     WHERE a.budget_prep_month IS NOT NULL AND a.owner_id IS NOT NULL`
  );
  let sent = 0;
  for (const r of rows.rows) {
    const windowStart = budgetReminderDue(r.budget_prep_month, today, r.budget_reminded_for);
    if (!windowStart) continue;
    const claim = await query(
      `UPDATE crm_accounts SET budget_reminded_for = $2::date
       WHERE customer_id = $1 AND budget_reminded_for IS DISTINCT FROM $2::date`,
      [r.customer_id, windowStart]
    );
    if ((claim.rowCount ?? 0) === 0) continue;
    const emails = await getEmailsByIds([r.owner_id]);
    if (emails.length === 0) continue;
    const { subject, html } = crmBudgetWindowEmail({
      customerName: r.customer_name,
      windowStart,
      today,
      fiscalYearStartMonth: r.fiscal_year_start_month,
      approvalMonth: r.budget_approval_month,
      notes: r.budget_notes,
    });
    sendMailInBackground({ to: emails, subject, html });
    sent++;
  }
  return sent;
}
