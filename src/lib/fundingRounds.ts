// Investor & Government Relations, part 3 (0.5.102, docs/erp-v6-roadmap.md):
// funding rounds and each investor's way through one.
//
// The user's answers (2026-12-08, "go"): equity or loan rounds, as
// Accounting records investments; the pre-money valuation and % offered
// kept per round; and the accountant records the money. So:
//   - Committed hands the investor to Accounting (in_accounting) and emails
//     the accountant (Approve on Accounting, else the Super Admins) to
//     expect it;
//   - Invested is reached only by linking the investment Accounting
//     recorded for that investor (linkInvestment), and unlinking it goes
//     back to Committed.
// Every stage change is kept (round_investor_stages).
import { query, withTransaction } from "@/lib/db";
import { assertNothingUnder } from "@/lib/inUse";
import { approverEmails } from "@/lib/approvals";
import { sendMailInBackground } from "@/lib/mailer";
import { todayMuscat } from "@/lib/time";
import { investorCommittedEmail } from "@/lib/relationsEmailTemplates";
import { RelationConflictError } from "@/lib/relations";
import { roundCapIssueCount, roundEntryOnCapTable } from "@/lib/capTable";
import type { RoundEntryInput, RoundInput, RoundStage, RoundStatus, RoundType } from "@/lib/relationsDisplay";
import type { InvestmentStatus, InvestmentType } from "@/lib/investorsDisplay";

export type RoundRow = {
  id: number;
  name: string;
  round_type: RoundType;
  target_amount: string;
  currency: string;
  pre_money_valuation: string | null;
  equity_offered_pct: string | null;
  opens_on: string | null;
  closes_on: string | null;
  status: RoundStatus;
  notes: string;
  created_at: Date;
  updated_at: Date;
};

const ROUND_COLUMNS = `id, name, round_type, target_amount, currency, pre_money_valuation, equity_offered_pct,
  opens_on, closes_on, status, notes, created_at, updated_at`;

export type LinkedInvestment = {
  id: number;
  amount: string;
  currency: string;
  date: string;
  investment_type: InvestmentType;
  status: InvestmentStatus;
};

export type RoundEntryRow = {
  id: number;
  round_id: number;
  round_name: string;
  round_currency: string;
  org_id: number;
  investor_name: string;
  owner_name: string | null;
  in_accounting: boolean;
  stage: RoundStage;
  expected_amount: string | null;
  committed_amount: string | null;
  committed_on: string | null;
  declined_reason: string;
  notes: string;
  investment: LinkedInvestment | null;
  stage_changed_at: Date;
  last_contact_at: Date | null;
  next_follow_up_on: string | null;
  history: { from_stage: RoundStage | null; to_stage: RoundStage; changed_at: string; changed_by_name: string | null }[];
};

const ENTRY_SELECT = `
  SELECT ri.id, ri.round_id, r.name AS round_name, r.currency AS round_currency, ri.org_id,
         inv.name AS investor_name, COALESCE(NULLIF(ou.name, ''), ou.username) AS owner_name, inv.in_accounting,
         ri.stage, ri.expected_amount, ri.committed_amount, ri.committed_on, ri.declined_reason, ri.notes,
         CASE WHEN i.id IS NULL THEN NULL ELSE json_build_object('id', i.id, 'amount', i.amount::text, 'currency', i.currency,
           'date', i.date::text, 'investment_type', i.investment_type, 'status', i.status) END AS investment,
         ri.stage_changed_at,
         (SELECT MAX(x.happened_at) FROM relation_interactions x WHERE x.org_id = o.id AND x.happened_at <= now()) AS last_contact_at,
         (SELECT MIN(x.follow_up_on) FROM relation_interactions x WHERE x.org_id = o.id AND x.follow_up_done_at IS NULL) AS next_follow_up_on,
         COALESCE((SELECT json_agg(json_build_object('from_stage', h.from_stage, 'to_stage', h.to_stage, 'changed_at', h.changed_at,
                    'changed_by_name', COALESCE(NULLIF(hu.name, ''), hu.username)) ORDER BY h.changed_at, h.id)
                   FROM round_investor_stages h LEFT JOIN users hu ON hu.id = h.changed_by WHERE h.round_investor_id = ri.id), '[]') AS history
  FROM round_investors ri
  JOIN funding_rounds r ON r.id = ri.round_id
  JOIN relation_orgs o ON o.id = ri.org_id
  JOIN investors inv ON inv.id = o.investor_id
  LEFT JOIN users ou ON ou.id = o.owner_id
  LEFT JOIN investments i ON i.id = ri.investment_id
`;

// Pipeline order: furthest along first, then by name.
const STAGE_ORDER = `array_position(ARRAY['invested','committed','term_sheet','due_diligence','materials','meeting','contacted','identified','declined']::text[], ri.stage)`;

export async function listRounds(): Promise<RoundRow[]> {
  const res = await query<RoundRow>(
    `SELECT ${ROUND_COLUMNS} FROM funding_rounds
     ORDER BY array_position(ARRAY['open','planned','closed','cancelled']::text[], status), opens_on DESC NULLS LAST, id DESC`
  );
  return res.rows;
}

export async function getRound(id: number): Promise<RoundRow | null> {
  const res = await query<RoundRow>(`SELECT ${ROUND_COLUMNS} FROM funding_rounds WHERE id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Every round's entries, slim, for the rounds list's totals.
export async function listEntryAmounts(): Promise<
  { round_id: number; stage: RoundStage; expected_amount: string | null; committed_amount: string | null }[]
> {
  const res = await query(`SELECT round_id, stage, expected_amount, committed_amount FROM round_investors`);
  return res.rows;
}

const ROUND_PARAMS = (r: RoundInput) => [
  r.name,
  r.roundType,
  r.targetAmount,
  r.currency,
  r.preMoneyValuation,
  r.equityOfferedPct,
  r.opensOn,
  r.closesOn,
  r.status,
  r.notes,
];

export async function createRound(input: RoundInput, actorId: number): Promise<RoundRow> {
  const res = await query<RoundRow>(
    `INSERT INTO funding_rounds (name, round_type, target_amount, currency, pre_money_valuation, equity_offered_pct, opens_on, closes_on, status, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING ${ROUND_COLUMNS}`,
    [...ROUND_PARAMS(input), actorId]
  );
  return res.rows[0];
}

// The currency can't change once an investor has an amount in the round.
// Once its shares are on the cap table (0.5.125), neither can its type, its
// currency or its pre-money valuation: the price came from them.
export async function updateRound(id: number, input: RoundInput): Promise<RoundRow | null> {
  const current = await getRound(id);
  if (!current) return null;
  const preChanged = (current.pre_money_valuation === null ? null : Number(current.pre_money_valuation)) !== input.preMoneyValuation;
  if ((current.round_type !== input.roundType || current.currency !== input.currency || preChanged) && (await roundCapIssueCount(id)) > 0) {
    throw new RelationConflictError(
      "This round's shares are on the cap table at its pre-money valuation: undo that entry on the cap table first to change the type, currency or valuation."
    );
  }
  if (current.currency !== input.currency) {
    const amounts = await query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM round_investors WHERE round_id = $1 AND (expected_amount IS NOT NULL OR committed_amount IS NOT NULL)`,
      [id]
    );
    if (amounts.rows[0].n > 0) {
      throw new RelationConflictError(`Investors in this round have amounts in ${current.currency}: the currency can't change now.`);
    }
  }
  const res = await query<RoundRow>(
    `UPDATE funding_rounds SET name = $1, round_type = $2, target_amount = $3, currency = $4, pre_money_valuation = $5,
       equity_offered_pct = $6, opens_on = $7, closes_on = $8, status = $9, notes = $10, updated_at = now()
     WHERE id = $11 RETURNING ${ROUND_COLUMNS}`,
    [...ROUND_PARAMS(input), id]
  );
  return res.rows[0] ?? null;
}

// Refused once anyone has committed: cancel the round instead. Refused too
// while it has an issue on the cap table (0.5.125).
export async function deleteRound(id: number): Promise<boolean> {
  const c = (
    await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM round_investors WHERE round_id = $1 AND stage IN ('committed', 'invested')`, [id])
  ).rows[0];
  assertNothingUnder("round", [
    { count: c.n, one: "committed investor (set it Cancelled instead)", many: "committed investors (set it Cancelled instead)" },
    { count: await roundCapIssueCount(id), one: "entry on the cap table", many: "entries on the cap table" },
  ]);
  const res = await query(`DELETE FROM funding_rounds WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

export async function listRoundEntries(roundId: number): Promise<RoundEntryRow[]> {
  const res = await query<RoundEntryRow>(`${ENTRY_SELECT} WHERE ri.round_id = $1 ORDER BY ${STAGE_ORDER}, lower(inv.name)`, [roundId]);
  return res.rows;
}

// One investor's rounds, for its page.
export async function listEntriesForOrg(orgId: number): Promise<RoundEntryRow[]> {
  const res = await query<RoundEntryRow>(`${ENTRY_SELECT} WHERE ri.org_id = $1 ORDER BY r.opens_on DESC NULLS LAST, r.id DESC`, [orgId]);
  return res.rows;
}

export async function getRoundEntry(id: number): Promise<RoundEntryRow | null> {
  const res = await query<RoundEntryRow>(`${ENTRY_SELECT} WHERE ri.id = $1`, [id]);
  return res.rows[0] ?? null;
}

async function recordStage(client: { query: (s: string, p: unknown[]) => Promise<unknown> }, entryId: number, from: RoundStage | null, to: RoundStage, actorId: number) {
  await client.query(
    `INSERT INTO round_investor_stages (round_investor_id, from_stage, to_stage, changed_by) VALUES ($1, $2, $3, $4)`,
    [entryId, from, to, actorId]
  );
}

// Only investors (not government bodies), once per round.
export async function addInvestorToRound(
  roundId: number,
  orgId: number,
  input: { expectedAmount: number | null; notes: string },
  actorId: number
): Promise<RoundEntryRow | null> {
  const round = await getRound(roundId);
  if (!round) return null;
  const org = await query<{ investor_id: number | null }>(`SELECT investor_id FROM relation_orgs WHERE id = $1`, [orgId]);
  if (!org.rows[0]) throw new RelationConflictError("That investor no longer exists: reload the page.");
  if (org.rows[0].investor_id === null) throw new RelationConflictError("Only investors can be added to a funding round.");
  const exists = await query(`SELECT 1 FROM round_investors WHERE round_id = $1 AND org_id = $2`, [roundId, orgId]);
  if ((exists.rowCount ?? 0) > 0) throw new RelationConflictError("That investor is already in this round.");
  const id = await withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO round_investors (round_id, org_id, expected_amount, notes, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [roundId, orgId, input.expectedAmount, input.notes, actorId]
    );
    await recordStage(client, res.rows[0].id, null, "identified", actorId);
    await client.query(`UPDATE funding_rounds SET updated_at = now() WHERE id = $1`, [roundId]);
    return res.rows[0].id;
  });
  return getRoundEntry(id);
}

export async function updateRoundEntry(id: number, input: RoundEntryInput): Promise<RoundEntryRow | null> {
  const current = await getRoundEntry(id);
  if (!current) return null;
  if ((current.stage === "committed" || current.stage === "invested") && input.committedAmount === null) {
    throw new RelationConflictError("A committed investor needs the committed amount.");
  }
  await query(
    `UPDATE round_investors SET expected_amount = $2, committed_amount = $3, committed_on = $4, declined_reason = $5, notes = $6, updated_at = now()
     WHERE id = $1`,
    [id, input.expectedAmount, input.committedAmount, input.committedOn, input.declinedReason, input.notes]
  );
  return getRoundEntry(id);
}

// Refused while an investment is linked: unlink it first. Refused too while
// its shares are on the cap table (0.5.125).
export async function removeFromRound(id: number): Promise<boolean> {
  const current = await getRoundEntry(id);
  if (!current) return false;
  if (current.investment) throw new RelationConflictError("Its investment is linked: unlink it first.");
  if (await roundEntryOnCapTable(id)) throw new RelationConflictError("Its shares are on the cap table: undo that entry there first.");
  await query(`DELETE FROM round_investors WHERE id = $1`, [id]);
  return true;
}

export type StageChange = { stage: RoundStage; committedAmount: number | null; committedOn: string | null; declinedReason: string };

// Any stage but Invested (linkInvestment's). Committed needs an amount; it
// hands the investor to Accounting and emails the accountant.
export async function changeStage(id: number, change: StageChange, actor: { id: number; name: string }): Promise<RoundEntryRow | null> {
  const current = await getRoundEntry(id);
  if (!current) return null;
  if (change.stage === "invested") throw new RelationConflictError("Invested comes from linking the investment Accounting recorded.");
  if (current.stage === "invested") throw new RelationConflictError("This investor's investment is linked: unlink it first to change the stage.");
  if (current.stage === change.stage) return current;
  const committing = change.stage === "committed";
  const amount = committing ? change.committedAmount ?? (current.committed_amount === null ? null : Number(current.committed_amount)) : null;
  if (committing && (amount === null || !(amount > 0))) throw new RelationConflictError("Enter the committed amount.");
  const committedOn = committing ? change.committedOn ?? current.committed_on ?? todayMuscat() : null;
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE round_investors SET stage = $2, stage_changed_at = now(), updated_at = now(),
         committed_amount = CASE WHEN $3::numeric IS NULL THEN committed_amount ELSE $3::numeric END,
         committed_on = CASE WHEN $4::date IS NULL THEN committed_on ELSE $4::date END,
         declined_reason = CASE WHEN $2 = 'declined' THEN $5 ELSE declined_reason END
       WHERE id = $1`,
      [id, change.stage, amount, committedOn, change.declinedReason]
    );
    await recordStage(client, id, current.stage, change.stage, actor.id);
    if (committing) {
      // Accounting will record the money against this investor.
      await client.query(
        `UPDATE investors SET in_accounting = true WHERE id = (SELECT investor_id FROM relation_orgs WHERE id = $1)`,
        [current.org_id]
      );
    }
    await client.query(`UPDATE funding_rounds SET updated_at = now() WHERE id = $1`, [current.round_id]);
  });
  const updated = await getRoundEntry(id);
  if (committing && updated) {
    const to = await approverEmails({ kind: "accountant", approverId: null });
    if (to.length > 0) {
      const { subject, html } = investorCommittedEmail({
        investorName: updated.investor_name,
        roundName: updated.round_name,
        amount: updated.committed_amount ?? "0",
        currency: updated.round_currency,
        committedOn: updated.committed_on ?? todayMuscat(),
        byName: actor.name,
      });
      sendMailInBackground({ to, subject, html });
    }
  }
  return updated;
}

// The investor's investments in Accounting that no other round entry links
// (and this entry's own), newest first.
export async function listLinkableInvestments(entryId: number): Promise<LinkedInvestment[] | null> {
  const entry = await query<{ investor_id: number }>(
    `SELECT o.investor_id FROM round_investors ri JOIN relation_orgs o ON o.id = ri.org_id WHERE ri.id = $1`,
    [entryId]
  );
  if (!entry.rows[0]) return null;
  const res = await query<LinkedInvestment>(
    `SELECT i.id, i.amount::text AS amount, i.currency, i.date::text AS date, i.investment_type, i.status
     FROM investments i
     WHERE i.investor_id = $1 AND NOT EXISTS (SELECT 1 FROM round_investors ri WHERE ri.investment_id = i.id AND ri.id <> $2)
     ORDER BY i.date DESC, i.id DESC`,
    [entry.rows[0].investor_id, entryId]
  );
  return res.rows;
}

// Links the investment Accounting recorded: the entry becomes Invested. Its
// committed amount is filled from the investment when it had none.
export async function linkInvestment(entryId: number, investmentId: number, actorId: number): Promise<RoundEntryRow | null> {
  const current = await getRoundEntry(entryId);
  if (!current) return null;
  const linkable = await listLinkableInvestments(entryId);
  const inv = linkable?.find((i) => i.id === investmentId);
  if (!inv) throw new RelationConflictError("That investment isn't this investor's, or another round already has it: reload and pick again.");
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE round_investors SET investment_id = $2, stage = 'invested', stage_changed_at = now(), updated_at = now(),
         committed_amount = COALESCE(committed_amount, CASE WHEN $3::text = $4::text THEN $5::numeric END),
         committed_on = COALESCE(committed_on, $6::date)
       WHERE id = $1`,
      [entryId, investmentId, inv.currency, current.round_currency, inv.amount, inv.date]
    );
    if (current.stage !== "invested") await recordStage(client, entryId, current.stage, "invested", actorId);
    await client.query(`UPDATE funding_rounds SET updated_at = now() WHERE id = $1`, [current.round_id]);
  });
  return getRoundEntry(entryId);
}

// Back to Committed; the investment stays in Accounting. Refused while the
// investor's shares from it are on the cap table (0.5.125).
export async function unlinkInvestment(entryId: number, actorId: number): Promise<RoundEntryRow | null> {
  const current = await getRoundEntry(entryId);
  if (!current) return null;
  if (current.stage !== "invested" && !current.investment) return current;
  if (await roundEntryOnCapTable(entryId)) {
    throw new RelationConflictError("Its shares are on the cap table: undo that funding round entry on the cap table first.");
  }
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE round_investors SET investment_id = NULL, stage = 'committed', stage_changed_at = now(), updated_at = now() WHERE id = $1`,
      [entryId]
    );
    await recordStage(client, entryId, current.stage, "committed", actorId);
  });
  return getRoundEntry(entryId);
}
