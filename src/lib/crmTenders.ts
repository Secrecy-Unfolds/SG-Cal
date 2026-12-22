// Customer Relations, item 4 (0.5.116, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15"): a tender opportunity's details and the bid / no-bid
// decision. One crm_tenders row per opportunity, made when its details are
// first saved.
import { query, withTransaction } from "@/lib/db";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { muscatInputToUTC, todayMuscat } from "@/lib/time";
import { crmTenderDeadlineEmail } from "@/lib/crmEmailTemplates";
import { getCrmOpportunity } from "@/lib/crm";
import type { CrmBidDecision, CrmBidDecisionInput, CrmTenderInput } from "@/lib/crmDisplay";

export type CrmTenderRow = {
  opportunity_id: number;
  reference: string;
  issuing_body: string;
  submission_deadline: Date | null;
  clarification_deadline: string | null;
  bid_bond_required: boolean;
  bid_bond_amount: string | null;
  bid_bond_currency: string;
  notes: string;
  decision: CrmBidDecision;
  score_fit: number | null;
  score_competition: number | null;
  score_cost: number | null;
  score_strategic: number | null;
  decision_note: string;
  decided_by_name: string | null;
  decided_at: Date | null;
  updated_at: Date;
};

const TENDER_SELECT = `
  SELECT t.opportunity_id, t.reference, t.issuing_body, t.submission_deadline,
         t.clarification_deadline::text AS clarification_deadline, t.bid_bond_required, t.bid_bond_amount::text AS bid_bond_amount,
         t.bid_bond_currency, t.notes, t.decision, t.score_fit, t.score_competition, t.score_cost, t.score_strategic,
         t.decision_note, COALESCE(NULLIF(u.name, ''), u.username) AS decided_by_name, t.decided_at, t.updated_at
  FROM crm_tenders t
  LEFT JOIN users u ON u.id = t.decided_by
`;

export async function getCrmTender(opportunityId: number): Promise<CrmTenderRow | null> {
  const res = await query<CrmTenderRow>(`${TENDER_SELECT} WHERE t.opportunity_id = $1`, [opportunityId]);
  return res.rows[0] ?? null;
}

// Saves the details (the decision is separate). A new submission deadline
// is reminded again. Null when the opportunity is gone.
export async function saveCrmTender(opportunityId: number, input: CrmTenderInput): Promise<CrmTenderRow | null> {
  if (!(await getCrmOpportunity(opportunityId))) return null;
  const deadline = input.submissionDate ? muscatInputToUTC(input.submissionDate, input.submissionTime) : null;
  await query(
    `INSERT INTO crm_tenders (opportunity_id, reference, issuing_body, submission_deadline, clarification_deadline,
                              bid_bond_required, bid_bond_amount, bid_bond_currency, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (opportunity_id) DO UPDATE SET
       reference = EXCLUDED.reference, issuing_body = EXCLUDED.issuing_body,
       week_reminded_at = CASE WHEN crm_tenders.submission_deadline IS DISTINCT FROM EXCLUDED.submission_deadline THEN NULL ELSE crm_tenders.week_reminded_at END,
       day_reminded_at = CASE WHEN crm_tenders.submission_deadline IS DISTINCT FROM EXCLUDED.submission_deadline THEN NULL ELSE crm_tenders.day_reminded_at END,
       submission_deadline = EXCLUDED.submission_deadline, clarification_deadline = EXCLUDED.clarification_deadline,
       bid_bond_required = EXCLUDED.bid_bond_required, bid_bond_amount = EXCLUDED.bid_bond_amount,
       bid_bond_currency = EXCLUDED.bid_bond_currency, notes = EXCLUDED.notes, updated_at = now()`,
    [
      opportunityId,
      input.reference,
      input.issuingBody,
      deadline,
      input.clarificationDeadline,
      input.bidBondRequired,
      input.bidBondRequired ? input.bidBondAmount : null,
      input.bidBondCurrency,
      input.notes,
    ]
  );
  return getCrmTender(opportunityId);
}

// Records the decision and its scorecard, and who made it. No bid closes an
// open opportunity as Lost ("No bid: …"). Null when the opportunity is gone.
export async function decideCrmBid(opportunityId: number, input: CrmBidDecisionInput, actorId: number): Promise<CrmTenderRow | null> {
  const opp = await getCrmOpportunity(opportunityId);
  if (!opp) return null;
  await withTransaction(async (client) => {
    const decided = input.decision !== "pending";
    await client.query(
      `INSERT INTO crm_tenders (opportunity_id, decision, score_fit, score_competition, score_cost, score_strategic,
                                decision_note, decided_by, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (opportunity_id) DO UPDATE SET
         decision = EXCLUDED.decision, score_fit = EXCLUDED.score_fit, score_competition = EXCLUDED.score_competition,
         score_cost = EXCLUDED.score_cost, score_strategic = EXCLUDED.score_strategic, decision_note = EXCLUDED.decision_note,
         decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at, updated_at = now()`,
      [
        opportunityId,
        input.decision,
        input.scores.fit,
        input.scores.competition,
        input.scores.cost,
        input.scores.strategic,
        input.note,
        decided ? actorId : null,
        decided ? new Date() : null,
      ]
    );
    if (input.decision === "no_bid" && opp.stage !== "won" && opp.stage !== "lost") {
      await client.query(
        `UPDATE crm_opportunities SET stage = 'lost', probability = 0, lost_reason = $2, closed_on = $3::date, updated_at = now()
         WHERE id = $1`,
        [opportunityId, `No bid: ${input.note}`.slice(0, 1000), todayMuscat()]
      );
    }
  });
  return getCrmTender(opportunityId);
}

// ---- Submission deadline reminders (the sweep's "sweep.crm" step) ----

type DueTender = {
  opportunity_id: number;
  opportunity_name: string;
  customer_name: string;
  reference: string;
  issuing_body: string;
  submission_deadline: Date;
  decision: CrmBidDecision;
  for_user_id: number | null;
  which: "week" | "day";
};

// A week before the submission deadline, and on its day (Muscat), to the
// opportunity's owner, else the customer's owner, else whoever made the
// opportunity. Not for a No bid or a closed opportunity. Claims each one so
// overlapping sweeps can't both send it. Returns how many were sent.
export async function sendCrmTenderReminders(): Promise<number> {
  const today = todayMuscat();
  const due = await query<DueTender>(
    `SELECT t.opportunity_id, o.name AS opportunity_name, c.name AS customer_name, t.reference, t.issuing_body,
            t.submission_deadline, t.decision, COALESCE(o.owner_id, a.owner_id, o.created_by) AS for_user_id,
            CASE WHEN (t.submission_deadline AT TIME ZONE 'Asia/Muscat')::date <= $1::date THEN 'day' ELSE 'week' END AS which
     FROM crm_tenders t
     JOIN crm_opportunities o ON o.id = t.opportunity_id
     JOIN customers c ON c.id = o.customer_id
     JOIN crm_accounts a ON a.customer_id = o.customer_id
     WHERE t.submission_deadline IS NOT NULL AND t.submission_deadline > now() - interval '1 day'
       AND t.decision <> 'no_bid' AND o.stage NOT IN ('won', 'lost')
       AND (
         ((t.submission_deadline AT TIME ZONE 'Asia/Muscat')::date <= $1::date AND t.day_reminded_at IS NULL)
         OR ((t.submission_deadline AT TIME ZONE 'Asia/Muscat')::date <= $1::date + 7 AND t.week_reminded_at IS NULL
             AND (t.submission_deadline AT TIME ZONE 'Asia/Muscat')::date > $1::date)
       )
     ORDER BY t.submission_deadline
     LIMIT 200`,
    [today]
  );
  let sent = 0;
  for (const t of due.rows) {
    const column = t.which === "day" ? "day_reminded_at" : "week_reminded_at";
    // The day's reminder also stands for the week's, so a deadline added
    // late doesn't send both.
    const claim = await query(
      `UPDATE crm_tenders SET ${column} = now()${t.which === "day" ? ", week_reminded_at = COALESCE(week_reminded_at, now())" : ""}
       WHERE opportunity_id = $1 AND ${column} IS NULL`,
      [t.opportunity_id]
    );
    if ((claim.rowCount ?? 0) === 0 || t.for_user_id === null) continue;
    const emails = await getEmailsByIds([t.for_user_id]);
    if (emails.length === 0) continue;
    const { subject, html } = crmTenderDeadlineEmail({
      opportunityName: t.opportunity_name,
      customerName: t.customer_name,
      reference: t.reference,
      issuingBody: t.issuing_body,
      deadline: new Date(t.submission_deadline),
      decision: t.decision,
      today: t.which === "day",
    });
    sendMailInBackground({ to: emails, subject, html });
    sent++;
  }
  return sent;
}
