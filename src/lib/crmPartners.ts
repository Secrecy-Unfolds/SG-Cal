// Customer Relations item 11 (0.5.124, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15", item 3 → 11): local partners (commission agents and
// referral partners) and their commission.
//
// A partner is a customer-list entry of type Partner with an agreement
// (crm_partners, one per customer) and its due diligence; a partner goes on
// a deal as a crm_commissions row with that deal's terms. Expected while the
// deal is open, earned once it's Won; Approve on Sales fixes the amount,
// then it's marked paid with the date and reference. Accounting pays it the
// way it pays anything else: nothing here posts to the books. The labels,
// checks and the working-out are lib/crmPartnersDisplay.ts.
import { query } from "@/lib/db";
import { CrmConflictError, getCrmAccount, getCrmOpportunity } from "@/lib/crm";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { getMuscatNowParts, todayMuscat } from "@/lib/time";
import { crmPartnerRenewalEmail } from "@/lib/crmEmailTemplates";
import type { CrmOrgType, CrmStage, CrmStatus } from "@/lib/crmDisplay";
import {
  CRM_PARTNER_KIND_LABELS,
  allChecksDone,
  commissionAmount,
  partnerEligibility,
  renewalReminderDue,
  type CrmCommissionBasis,
  type CrmCommissionInput,
  type CrmCommissionPaidInput,
  type CrmDdDecision,
  type CrmDdDecisionInput,
  type CrmDueDiligenceInput,
  type CrmPartnerInput,
  type CrmPartnerKind,
} from "@/lib/crmPartnersDisplay";

// ---- The agreement and its due diligence ----

export type CrmPartnerRow = {
  customer_id: number;
  name: string;
  country: string;
  owner_id: number | null;
  owner_name: string | null;
  kind: CrmPartnerKind;
  territories: string[];
  customer_types: CrmOrgType[];
  exclusive: boolean;
  commission_basis: CrmCommissionBasis;
  commission_percent: string | null;
  commission_amount: string | null;
  commission_currency: string;
  starts_on: string | null;
  ends_on: string | null;
  registration_no: string;
  notes: string;
  dd_background: boolean;
  dd_no_officials: boolean;
  dd_anti_bribery: boolean;
  dd_notes: string;
  dd_decision: CrmDdDecision;
  dd_decision_note: string;
  dd_decided_by_name: string | null;
  dd_decided_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const PARTNER_SELECT = `
  SELECT p.customer_id, c.name, a.country, a.owner_id, COALESCE(NULLIF(ou.name, ''), ou.username) AS owner_name,
         p.kind, p.territories, p.customer_types, p.exclusive, p.commission_basis,
         p.commission_percent::text AS commission_percent, p.commission_amount::text AS commission_amount, p.commission_currency,
         p.starts_on::text AS starts_on, p.ends_on::text AS ends_on, p.registration_no, p.notes,
         p.dd_background, p.dd_no_officials, p.dd_anti_bribery, p.dd_notes, p.dd_decision, p.dd_decision_note,
         COALESCE(NULLIF(du.name, ''), du.username) AS dd_decided_by_name, p.dd_decided_at, p.created_at, p.updated_at
  FROM crm_partners p
  JOIN customers c ON c.id = p.customer_id
  JOIN crm_accounts a ON a.customer_id = p.customer_id
  LEFT JOIN users ou ON ou.id = a.owner_id
  LEFT JOIN users du ON du.id = p.dd_decided_by
`;

export async function getCrmPartner(customerId: number): Promise<CrmPartnerRow | null> {
  const res = await query<CrmPartnerRow>(`${PARTNER_SELECT} WHERE p.customer_id = $1`, [customerId]);
  return res.rows[0] ?? null;
}

// Every agreement, by partner name (the deal page's picker, the report).
export async function listCrmPartners(): Promise<CrmPartnerRow[]> {
  const res = await query<CrmPartnerRow>(`${PARTNER_SELECT} ORDER BY lower(c.name), p.customer_id`);
  return res.rows;
}

// The Partners tab: every customer of type Partner and anyone else with an
// agreement, with the agreement when there is one.
export type CrmPartnerListRow = {
  customer_id: number;
  name: string;
  country: string;
  status: CrmStatus;
  owner_name: string | null;
  partner: CrmPartnerRow | null;
};

export async function listCrmPartnerAccounts(): Promise<CrmPartnerListRow[]> {
  const [accounts, partners] = await Promise.all([
    query<Omit<CrmPartnerListRow, "partner">>(
      `SELECT c.id AS customer_id, c.name, a.country, a.status, COALESCE(NULLIF(u.name, ''), u.username) AS owner_name
       FROM customers c JOIN crm_accounts a ON a.customer_id = c.id LEFT JOIN users u ON u.id = a.owner_id
       WHERE a.org_type = 'partner' OR EXISTS (SELECT 1 FROM crm_partners p WHERE p.customer_id = c.id)
       ORDER BY lower(c.name), c.id`
    ),
    listCrmPartners(),
  ]);
  const byId = new Map(partners.map((p) => [p.customer_id, p]));
  return accounts.rows.map((a) => ({ ...a, partner: byId.get(a.customer_id) ?? null }));
}

// Sets up or changes the agreement. Only a customer of type Partner has
// one. Null when the customer is gone.
export async function saveCrmPartner(customerId: number, input: CrmPartnerInput, userId: number): Promise<CrmPartnerRow | null> {
  const account = await getCrmAccount(customerId);
  if (!account) return null;
  if (account.org_type !== "partner") {
    throw new CrmConflictError("Only a customer of type Partner has a partner agreement. Change its type to Partner first (Edit).");
  }
  await query(
    `INSERT INTO crm_partners (customer_id, kind, territories, customer_types, exclusive, commission_basis, commission_percent,
                               commission_amount, commission_currency, starts_on, ends_on, registration_no, notes, created_by)
     VALUES ($1, $2, $3::text[], $4::text[], $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (customer_id) DO UPDATE SET
       kind = EXCLUDED.kind, territories = EXCLUDED.territories, customer_types = EXCLUDED.customer_types,
       exclusive = EXCLUDED.exclusive, commission_basis = EXCLUDED.commission_basis,
       commission_percent = EXCLUDED.commission_percent, commission_amount = EXCLUDED.commission_amount,
       commission_currency = EXCLUDED.commission_currency, starts_on = EXCLUDED.starts_on, ends_on = EXCLUDED.ends_on,
       registration_no = EXCLUDED.registration_no, notes = EXCLUDED.notes, updated_at = now()`,
    [
      customerId,
      input.kind,
      input.territories,
      input.customerTypes,
      input.exclusive,
      input.basis,
      input.basis === "percent" ? input.percent : null,
      input.basis === "fixed" ? input.amount : null,
      input.currency,
      input.startsOn,
      input.endsOn,
      input.registrationNo,
      input.notes,
      userId,
    ]
  );
  return getCrmPartner(customerId);
}

// How many of its commissions are approved or paid: those stay on record,
// so the agreement (or the partner) can't be removed while there are any.
async function settledForPartner(customerId: number): Promise<number> {
  const res = await query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM crm_commissions WHERE partner_id = $1 AND approved_at IS NOT NULL`,
    [customerId]
  );
  return res.rows[0]?.n ?? 0;
}

// Removes the agreement, and the partner from every deal it's on (none of
// them approved). False when there's no agreement.
export async function deleteCrmPartner(customerId: number): Promise<boolean> {
  const settled = await settledForPartner(customerId);
  if (settled > 0) {
    throw new CrmConflictError(
      `It has ${settled === 1 ? "an approved or paid commission" : `${settled} approved or paid commissions`} on record, so its agreement stays.`
    );
  }
  const res = await query(`DELETE FROM crm_partners WHERE customer_id = $1`, [customerId]);
  return (res.rowCount ?? 0) > 0;
}

// The three checks and the notes. Unticking a check takes back an approval
// (it has to be decided again). Null when there's no agreement.
export async function saveCrmDueDiligence(customerId: number, input: CrmDueDiligenceInput): Promise<CrmPartnerRow | null> {
  const all = input.background && input.noOfficials && input.antiBribery;
  const res = await query(
    `UPDATE crm_partners
        SET dd_background = $2, dd_no_officials = $3, dd_anti_bribery = $4, dd_notes = $5,
            dd_decision = CASE WHEN dd_decision = 'approved' AND NOT $6 THEN 'pending' ELSE dd_decision END,
            dd_decision_note = CASE WHEN dd_decision = 'approved' AND NOT $6 THEN '' ELSE dd_decision_note END,
            dd_decided_by = CASE WHEN dd_decision = 'approved' AND NOT $6 THEN NULL ELSE dd_decided_by END,
            dd_decided_at = CASE WHEN dd_decision = 'approved' AND NOT $6 THEN NULL ELSE dd_decided_at END,
            updated_at = now()
      WHERE customer_id = $1`,
    [customerId, input.background, input.noOfficials, input.antiBribery, input.notes, all]
  );
  return (res.rowCount ?? 0) > 0 ? getCrmPartner(customerId) : null;
}

// Approve on Sales: approving needs all three checks ticked; rejecting
// needs a reason. Deals it's already on keep it. Null when there's no
// agreement.
export async function decideCrmDueDiligence(customerId: number, input: CrmDdDecisionInput, actorId: number): Promise<CrmPartnerRow | null> {
  const partner = await getCrmPartner(customerId);
  if (!partner) return null;
  if (input.decision === "approved" && !allChecksDone(partner)) {
    throw new CrmConflictError("Tick all three due-diligence checks first (Due diligence → Edit checks)");
  }
  await query(
    `UPDATE crm_partners SET dd_decision = $2, dd_decision_note = $3, dd_decided_by = $4, dd_decided_at = now(), updated_at = now()
     WHERE customer_id = $1`,
    [customerId, input.decision, input.note, actorId]
  );
  return getCrmPartner(customerId);
}

// ---- A partner on a deal ----

export type CrmCommissionRow = {
  id: number;
  opportunity_id: number;
  opportunity_name: string;
  stage: CrmStage;
  value: string;
  deal_currency: string;
  closed_on: string | null;
  customer_id: number;
  customer_name: string;
  partner_id: number;
  partner_name: string;
  partner_kind: CrmPartnerKind;
  basis: CrmCommissionBasis;
  percent: string | null;
  fixed_amount: string | null;
  currency: string;
  customer_paid: boolean;
  customer_paid_on: string | null;
  approved_amount: string | null;
  approved_currency: string | null;
  approved_by_name: string | null;
  approved_at: Date | null;
  paid_on: string | null;
  paid_reference: string;
  paid_by_name: string | null;
  paid_at: Date | null;
  notes: string;
  created_at: Date;
};

const COMMISSION_SELECT = `
  SELECT k.id, k.opportunity_id, o.name AS opportunity_name, o.stage, o.value::text AS value, o.currency AS deal_currency,
         o.closed_on::text AS closed_on, o.customer_id, c.name AS customer_name, k.partner_id, pc.name AS partner_name,
         p.kind AS partner_kind, k.basis, k.percent::text AS percent, k.fixed_amount::text AS fixed_amount, k.currency,
         k.customer_paid, k.customer_paid_on::text AS customer_paid_on, k.approved_amount::text AS approved_amount,
         k.approved_currency, COALESCE(NULLIF(au.name, ''), au.username) AS approved_by_name, k.approved_at,
         k.paid_on::text AS paid_on, k.paid_reference, COALESCE(NULLIF(pu.name, ''), pu.username) AS paid_by_name, k.paid_at,
         k.notes, k.created_at
  FROM crm_commissions k
  JOIN crm_opportunities o ON o.id = k.opportunity_id
  JOIN customers c ON c.id = o.customer_id
  JOIN crm_partners p ON p.customer_id = k.partner_id
  JOIN customers pc ON pc.id = k.partner_id
  LEFT JOIN users au ON au.id = k.approved_by
  LEFT JOIN users pu ON pu.id = k.paid_by
`;

export type CrmCommissionFilters = { opportunityId?: number; partnerId?: number };

// Newest deal activity first: unpaid before paid, then by deal.
export async function listCrmCommissions(filters: CrmCommissionFilters = {}): Promise<CrmCommissionRow[]> {
  const where: string[] = ["true"];
  const params: unknown[] = [];
  if (filters.opportunityId) {
    params.push(filters.opportunityId);
    where.push(`k.opportunity_id = $${params.length}`);
  }
  if (filters.partnerId) {
    params.push(filters.partnerId);
    where.push(`k.partner_id = $${params.length}`);
  }
  const res = await query<CrmCommissionRow>(
    `${COMMISSION_SELECT} WHERE ${where.join(" AND ")}
     ORDER BY (k.paid_on IS NOT NULL), k.paid_on DESC NULLS LAST, o.closed_on DESC NULLS LAST, lower(o.name), lower(pc.name), k.id`,
    params
  );
  return res.rows;
}

export async function getCrmCommission(id: number): Promise<CrmCommissionRow | null> {
  const res = await query<CrmCommissionRow>(`${COMMISSION_SELECT} WHERE k.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Puts a partner on a deal with this deal's terms. The partner must have
// an approved due diligence and an agreement that hasn't ended; the deal
// must not be lost. Null when the deal is gone.
export async function addCrmCommission(opportunityId: number, input: CrmCommissionInput, userId: number): Promise<CrmCommissionRow | null> {
  const deal = await getCrmOpportunity(opportunityId);
  if (!deal) return null;
  if (deal.stage === "lost") throw new CrmConflictError("The deal is lost. Reopen it first to add a partner.");
  const partner = input.partnerId ? await getCrmPartner(input.partnerId) : null;
  if (!partner) throw new CrmConflictError("That partner has no agreement (or was deleted); choose another");
  if (partner.customer_id === deal.customer_id) throw new CrmConflictError("A customer can't be its own partner on a deal");
  const eligible = partnerEligibility(partner, todayMuscat());
  if (!eligible.ok) throw new CrmConflictError(`${partner.name} can't go on deals: ${eligible.reason.charAt(0).toLowerCase()}${eligible.reason.slice(1)}.`);
  const res = await query<{ id: number }>(
    `INSERT INTO crm_commissions (opportunity_id, partner_id, basis, percent, fixed_amount, currency, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (opportunity_id, partner_id) DO NOTHING RETURNING id`,
    [
      opportunityId,
      partner.customer_id,
      input.basis,
      input.basis === "percent" ? input.percent : null,
      input.basis === "fixed" ? input.amount : null,
      input.basis === "fixed" ? input.currency : deal.currency,
      input.notes,
      userId,
    ]
  );
  if (res.rows.length === 0) throw new CrmConflictError(`${partner.name} is already on this deal`);
  return getCrmCommission(res.rows[0].id);
}

const APPROVED_LOCK = "It's approved. Someone who can approve in Sales has to undo the approval first.";

// This deal's terms and notes, while it isn't approved. Null when gone.
export async function updateCrmCommission(id: number, input: CrmCommissionInput): Promise<CrmCommissionRow | null> {
  const current = await getCrmCommission(id);
  if (!current) return null;
  if (current.approved_at) throw new CrmConflictError(APPROVED_LOCK);
  const res = await query(
    `UPDATE crm_commissions SET basis = $2, percent = $3, fixed_amount = $4, currency = $5, notes = $6, updated_at = now()
     WHERE id = $1 AND approved_at IS NULL`,
    [
      id,
      input.basis,
      input.basis === "percent" ? input.percent : null,
      input.basis === "fixed" ? input.amount : null,
      input.basis === "fixed" ? input.currency : current.deal_currency,
      input.notes,
    ]
  );
  if ((res.rowCount ?? 0) === 0) throw new CrmConflictError(APPROVED_LOCK);
  return getCrmCommission(id);
}

// Takes the partner off the deal, while its commission isn't approved.
export async function removeCrmCommission(id: number): Promise<boolean> {
  const current = await getCrmCommission(id);
  if (!current) return false;
  if (current.approved_at) throw new CrmConflictError(APPROVED_LOCK);
  const res = await query(`DELETE FROM crm_commissions WHERE id = $1 AND approved_at IS NULL`, [id]);
  if ((res.rowCount ?? 0) === 0) throw new CrmConflictError(APPROVED_LOCK);
  return true;
}

// The "customer has paid us" tick, set by hand (invoices aren't linked to
// deals yet): only on a Won deal. Null when gone.
export async function setCrmCommissionCustomerPaid(id: number, paid: boolean): Promise<CrmCommissionRow | null> {
  const current = await getCrmCommission(id);
  if (!current) return null;
  if (paid && current.stage !== "won") throw new CrmConflictError("The deal isn't Won yet");
  await query(
    `UPDATE crm_commissions SET customer_paid = $2, customer_paid_on = CASE WHEN $2 THEN COALESCE(customer_paid_on, $3::date) END,
            updated_at = now()
     WHERE id = $1`,
    [id, paid, todayMuscat()]
  );
  return getCrmCommission(id);
}

// Approve on Sales: fixes what's owed, from the Won deal's value (or the
// fixed fee) as it is now. Null when gone.
export async function approveCrmCommission(id: number, actorId: number): Promise<CrmCommissionRow | null> {
  const current = await getCrmCommission(id);
  if (!current) return null;
  if (current.approved_at) throw new CrmConflictError("It's already approved");
  if (current.stage !== "won") throw new CrmConflictError("Only a Won deal's commission can be approved");
  const { amount, currency } = commissionAmount(current, { value: current.value, currency: current.deal_currency });
  if (amount <= 0) throw new CrmConflictError("It comes to 0. Set the deal's value first.");
  const res = await query(
    `UPDATE crm_commissions SET approved_amount = $2, approved_currency = $3, approved_by = $4, approved_at = now(), updated_at = now()
     WHERE id = $1 AND approved_at IS NULL`,
    [id, amount, currency, actorId]
  );
  if ((res.rowCount ?? 0) === 0) throw new CrmConflictError("It's already approved");
  return getCrmCommission(id);
}

// Records the payment Accounting made: the date and the reference. Null
// when gone.
export async function markCrmCommissionPaid(id: number, input: CrmCommissionPaidInput, actorId: number): Promise<CrmCommissionRow | null> {
  const current = await getCrmCommission(id);
  if (!current) return null;
  if (!current.approved_at) throw new CrmConflictError("Approve it first");
  if (current.paid_on) throw new CrmConflictError("It's already marked paid");
  const res = await query(
    `UPDATE crm_commissions SET paid_on = $2, paid_reference = $3, paid_by = $4, paid_at = now(), updated_at = now()
     WHERE id = $1 AND approved_at IS NOT NULL AND paid_on IS NULL`,
    [id, input.paidOn, input.reference, actorId]
  );
  if ((res.rowCount ?? 0) === 0) throw new CrmConflictError("It's already marked paid");
  return getCrmCommission(id);
}

// Approve on Sales, for a mistake: paid goes back to approved, approved
// back to earned. Null when gone.
export async function undoCrmCommission(id: number): Promise<{ row: CrmCommissionRow | null; undid: "paid" | "approval" } | null> {
  const current = await getCrmCommission(id);
  if (!current) return null;
  if (current.paid_on) {
    await query(`UPDATE crm_commissions SET paid_on = NULL, paid_reference = '', paid_by = NULL, paid_at = NULL, updated_at = now() WHERE id = $1`, [id]);
    return { row: await getCrmCommission(id), undid: "paid" };
  }
  if (current.approved_at) {
    await query(
      `UPDATE crm_commissions SET approved_amount = NULL, approved_currency = NULL, approved_by = NULL, approved_at = NULL, updated_at = now()
       WHERE id = $1 AND paid_on IS NULL`,
      [id]
    );
    return { row: await getCrmCommission(id), undid: "approval" };
  }
  throw new CrmConflictError("It isn't approved or paid, so there's nothing to undo");
}

// ---- The renewal reminder (the sweep's "sweep.crm" step) ----

// From this Muscat time, like the other customer reminders.
export const CRM_RENEWAL_REMINDER_FROM = "07:00";

// Emails each partner's account owner once, from 60 days before its
// agreement ends (the claim makes two overlapping sweeps send one; a new end
// date is reminded again). No owner, no email. Returns how many were sent.
export async function sendCrmPartnerRenewalReminders(): Promise<number> {
  const { hhmm } = getMuscatNowParts();
  if (hhmm < CRM_RENEWAL_REMINDER_FROM) return 0;
  const today = todayMuscat();
  const rows = await query<{
    customer_id: number;
    name: string;
    owner_id: number;
    kind: CrmPartnerKind;
    territories: string[];
    ends_on: string;
    renewal_reminded_for: string | null;
    open_deals: number;
  }>(
    `SELECT p.customer_id, c.name, a.owner_id, p.kind, p.territories, p.ends_on::text AS ends_on,
            p.renewal_reminded_for::text AS renewal_reminded_for,
            (SELECT COUNT(*) FROM crm_commissions k JOIN crm_opportunities o ON o.id = k.opportunity_id
              WHERE k.partner_id = p.customer_id AND o.stage NOT IN ('won', 'lost'))::int AS open_deals
     FROM crm_partners p JOIN customers c ON c.id = p.customer_id JOIN crm_accounts a ON a.customer_id = p.customer_id
     WHERE p.ends_on IS NOT NULL AND p.ends_on >= $1::date AND a.owner_id IS NOT NULL`,
    [today]
  );
  let sent = 0;
  for (const r of rows.rows) {
    const endsOn = renewalReminderDue(r.ends_on, today, r.renewal_reminded_for);
    if (!endsOn) continue;
    const claim = await query(
      `UPDATE crm_partners SET renewal_reminded_for = $2::date
       WHERE customer_id = $1 AND ends_on = $2::date AND renewal_reminded_for IS DISTINCT FROM $2::date`,
      [r.customer_id, endsOn]
    );
    if ((claim.rowCount ?? 0) === 0) continue;
    const emails = await getEmailsByIds([r.owner_id]);
    if (emails.length === 0) continue;
    const { subject, html } = crmPartnerRenewalEmail({
      partnerName: r.name,
      kindLabel: CRM_PARTNER_KIND_LABELS[r.kind],
      endsOn,
      today,
      territories: r.territories,
      openDeals: r.open_deals,
    });
    sendMailInBackground({ to: emails, subject, html });
    sent++;
  }
  return sent;
}
