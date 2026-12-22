// The cap table (0.5.125, docs/erp-v6-roadmap.md "Investor & Government
// Relations" item 12): holders, share classes, SAFEs and convertible notes,
// and the ledger of entries whose lines add up to every holding. The maths
// and the form checks are lib/capTableDisplay.ts; this reads and writes.
//
// Every write to the ledger takes the cap_settings row's lock first, so two
// entries can't be worked out from the same holdings at once. Only the
// latest entry can be undone. Accounting never reads any of it: the
// Relations module's routes (lib/relationsRoute.ts) are the only way in.
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { assertNothingUnder } from "@/lib/inUse";
import { RelationConflictError } from "@/lib/relations";
import {
  holdingsOf,
  planCapEvent,
  planRoundIssue,
  type CapBasis,
  type CapClassInput,
  type CapClassKind,
  type CapConvertibleInput,
  type CapConvertibleKind,
  type CapEventInput,
  type CapEventKind,
  type CapHolderInput,
  type CapHolderKind,
  type CapInstrument,
  type LineDraft,
} from "@/lib/capTableDisplay";
import type { RoundStage, RoundStatus } from "@/lib/relationsDisplay";

export type CapClassRow = {
  id: number;
  name: string;
  kind: CapClassKind;
  liquidation_multiple: string | null;
  participating: boolean;
  notes: string;
  in_use: boolean;
};

export type CapHolderRow = {
  id: number;
  // an investor's name from its Relations profile, so a rename there shows here
  name: string;
  kind: CapHolderKind;
  org_id: number | null;
  notes: string;
  in_use: boolean;
};

export type CapLineRow = {
  id: number;
  event_id: number;
  holder_id: number;
  instrument: CapInstrument;
  class_id: number | null;
  units: string;
  amount: string | null;
  round_investor_id: number | null;
  convertible_id: number | null;
};

export type CapEventRow = {
  id: number;
  kind: CapEventKind;
  happened_on: string;
  basis: CapBasis;
  round_id: number | null;
  round_name: string | null;
  unit_price: string | null;
  currency: string | null;
  note: string;
  created_by_name: string | null;
  created_at: Date;
  lines: CapLineRow[];
};

export type CapConvertibleRow = {
  id: number;
  holder_id: number;
  holder_name: string;
  kind: CapConvertibleKind;
  currency: string;
  amount: string;
  valuation_cap: string | null;
  discount_pct: string | null;
  interest_pct: string | null;
  issued_on: string;
  maturity_on: string | null;
  cancelled: boolean;
  notes: string;
  // the funding round entry it converted in, if it has
  converted_event_id: number | null;
  converted_on: string | null;
};

export type CapRoundEntry = {
  id: number;
  org_id: number;
  investor_name: string;
  stage: RoundStage;
  expected_amount: string | null;
  committed_amount: string | null;
  investment_amount: string | null;
  investment_currency: string | null;
  // on the cap table already (a line of one of the round's issues)
  issued: boolean;
  holder_id: number | null;
};

export type CapRoundRow = {
  id: number;
  name: string;
  status: RoundStatus;
  currency: string;
  target_amount: string;
  pre_money_valuation: string | null;
  equity_offered_pct: string | null;
  opens_on: string | null;
  closes_on: string | null;
  // its issues on the cap table, the first one's price and class holding for all
  issues: { event_id: number; happened_on: string; basis: CapBasis; unit_price: string | null; class_id: number | null }[];
  entries: CapRoundEntry[];
};

export type CapState = {
  basis: CapBasis;
  classes: CapClassRow[];
  holders: CapHolderRow[];
  events: CapEventRow[];
  convertibles: CapConvertibleRow[];
  rounds: CapRoundRow[];
};

const HOLDER_SELECT = `
  SELECT h.id, COALESCE(inv.name, h.name) AS name, h.kind, h.org_id, h.notes,
         (EXISTS (SELECT 1 FROM cap_lines l WHERE l.holder_id = h.id)
          OR EXISTS (SELECT 1 FROM cap_convertibles c WHERE c.holder_id = h.id)) AS in_use
  FROM cap_holders h
  LEFT JOIN relation_orgs o ON o.id = h.org_id
  LEFT JOIN investors inv ON inv.id = o.investor_id
`;

const CONVERTIBLE_SELECT = `
  SELECT c.id, c.holder_id, COALESCE(inv.name, h.name) AS holder_name, c.kind, c.currency, c.amount::text AS amount,
         c.valuation_cap::text AS valuation_cap, c.discount_pct::text AS discount_pct, c.interest_pct::text AS interest_pct,
         c.issued_on::text AS issued_on, c.maturity_on::text AS maturity_on, c.cancelled, c.notes,
         l.event_id AS converted_event_id, e.happened_on::text AS converted_on
  FROM cap_convertibles c
  JOIN cap_holders h ON h.id = c.holder_id
  LEFT JOIN relation_orgs o ON o.id = h.org_id
  LEFT JOIN investors inv ON inv.id = o.investor_id
  LEFT JOIN cap_lines l ON l.convertible_id = c.id
  LEFT JOIN cap_events e ON e.id = l.event_id
`;

export async function getCapBasis(): Promise<CapBasis> {
  const res = await query<{ basis: CapBasis }>(`SELECT basis FROM cap_settings WHERE id`);
  return res.rows[0]?.basis ?? "percent";
}

export async function listCapClasses(): Promise<CapClassRow[]> {
  const res = await query<CapClassRow>(
    `SELECT c.id, c.name, c.kind, c.liquidation_multiple::text AS liquidation_multiple, c.participating, c.notes,
            EXISTS (SELECT 1 FROM cap_lines l WHERE l.class_id = c.id) AS in_use
     FROM cap_classes c ORDER BY c.kind = 'preferred', c.id`
  );
  return res.rows;
}

export async function listCapHolders(): Promise<CapHolderRow[]> {
  const res = await query<CapHolderRow>(`${HOLDER_SELECT} ORDER BY h.kind = 'pool', lower(COALESCE(inv.name, h.name)), h.id`);
  return res.rows;
}

export async function listCapEvents(): Promise<CapEventRow[]> {
  const res = await query<CapEventRow>(
    `SELECT e.id, e.kind, e.happened_on::text AS happened_on, e.basis, e.round_id, r.name AS round_name,
            e.unit_price::text AS unit_price, e.currency, e.note, COALESCE(NULLIF(u.name, ''), u.username) AS created_by_name, e.created_at,
            COALESCE((SELECT json_agg(json_build_object('id', l.id, 'event_id', l.event_id, 'holder_id', l.holder_id, 'instrument', l.instrument,
                       'class_id', l.class_id, 'units', l.units::text, 'amount', l.amount::text, 'round_investor_id', l.round_investor_id,
                       'convertible_id', l.convertible_id) ORDER BY l.id)
                      FROM cap_lines l WHERE l.event_id = e.id), '[]') AS lines
     FROM cap_events e
     LEFT JOIN funding_rounds r ON r.id = e.round_id
     LEFT JOIN users u ON u.id = e.created_by
     ORDER BY e.id`
  );
  return res.rows;
}

export async function listCapConvertibles(): Promise<CapConvertibleRow[]> {
  const res = await query<CapConvertibleRow>(`${CONVERTIBLE_SELECT} ORDER BY c.cancelled, (l.id IS NOT NULL), c.issued_on, c.id`);
  return res.rows;
}

async function getCapConvertible(id: number): Promise<CapConvertibleRow | null> {
  const res = await query<CapConvertibleRow>(`${CONVERTIBLE_SELECT} WHERE c.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Every equity round with what the cap table needs: its issues, and each
// investor's stage, amounts, the investment Accounting recorded, and
// whether it's on the cap table yet.
export async function listCapRounds(): Promise<CapRoundRow[]> {
  const res = await query<CapRoundRow>(
    `SELECT r.id, r.name, r.status, r.currency, r.target_amount::text AS target_amount,
            r.pre_money_valuation::text AS pre_money_valuation, r.equity_offered_pct::text AS equity_offered_pct,
            r.opens_on::text AS opens_on, r.closes_on::text AS closes_on,
            COALESCE((SELECT json_agg(json_build_object('event_id', e.id, 'happened_on', e.happened_on::text, 'basis', e.basis, 'unit_price', e.unit_price::text,
                       'class_id', (SELECT l.class_id FROM cap_lines l WHERE l.event_id = e.id AND l.class_id IS NOT NULL ORDER BY l.id LIMIT 1))
                       ORDER BY e.id)
                      FROM cap_events e WHERE e.round_id = r.id), '[]') AS issues,
            COALESCE((SELECT json_agg(json_build_object('id', ri.id, 'org_id', ri.org_id, 'investor_name', inv.name, 'stage', ri.stage,
                       'expected_amount', ri.expected_amount::text, 'committed_amount', ri.committed_amount::text,
                       'investment_amount', i.amount::text, 'investment_currency', i.currency,
                       'issued', EXISTS (SELECT 1 FROM cap_lines l WHERE l.round_investor_id = ri.id),
                       'holder_id', h.id) ORDER BY lower(inv.name), ri.id)
                      FROM round_investors ri
                      JOIN relation_orgs o ON o.id = ri.org_id
                      JOIN investors inv ON inv.id = o.investor_id
                      LEFT JOIN investments i ON i.id = ri.investment_id
                      LEFT JOIN cap_holders h ON h.org_id = ri.org_id
                      WHERE ri.round_id = r.id), '[]') AS entries
     FROM funding_rounds r
     WHERE r.round_type = 'equity'
     ORDER BY r.opens_on NULLS LAST, r.id`
  );
  return res.rows;
}

export async function getCapState(): Promise<CapState> {
  const [basis, classes, holders, events, convertibles, rounds] = await Promise.all([
    getCapBasis(),
    listCapClasses(),
    listCapHolders(),
    listCapEvents(),
    listCapConvertibles(),
    listCapRounds(),
  ]);
  return { basis, classes, holders, events, convertibles, rounds };
}

// One investor's holder on the cap table and every line, for its page.
export async function getCapHolderForOrg(orgId: number): Promise<{ holderId: number; lines: CapLineRow[] } | null> {
  const holder = await query<{ id: number }>(`SELECT id FROM cap_holders WHERE org_id = $1`, [orgId]);
  if (!holder.rows[0]) return null;
  const lines = await query<CapLineRow>(
    `SELECT id, event_id, holder_id, instrument, class_id, units::text AS units, amount::text AS amount, round_investor_id, convertible_id FROM cap_lines`
  );
  return { holderId: holder.rows[0].id, lines: lines.rows };
}

// ---- The ledger ----

type Locked = {
  basis: CapBasis;
  lines: { holder_id: number; instrument: CapInstrument; class_id: number | null; units: string }[];
  holders: Map<number, { kind: CapHolderKind; name: string }>;
  classIds: Set<number>;
  poolHolderId: number | null;
  last: { id: number; happened_on: string } | null;
};

async function lockLedger(client: PoolClient): Promise<Locked> {
  // One after another: one connection runs one query at a time (pg
  // deprecates queuing them on it).
  const settings = await client.query<{ basis: CapBasis }>(`SELECT basis FROM cap_settings WHERE id FOR UPDATE`);
  const lines = await client.query<{ holder_id: number; instrument: CapInstrument; class_id: number | null; units: string }>(
    `SELECT holder_id, instrument, class_id, units::text AS units FROM cap_lines`
  );
  const holders = await client.query<{ id: number; kind: CapHolderKind; name: string }>(
    `SELECT h.id, h.kind, COALESCE(inv.name, h.name) AS name FROM cap_holders h
     LEFT JOIN relation_orgs o ON o.id = h.org_id LEFT JOIN investors inv ON inv.id = o.investor_id`
  );
  const classes = await client.query<{ id: number }>(`SELECT id FROM cap_classes`);
  const last = await client.query<{ id: number; happened_on: string }>(
    `SELECT id, happened_on::text AS happened_on FROM cap_events ORDER BY id DESC LIMIT 1`
  );
  const holderMap = new Map(holders.rows.map((h) => [h.id, { kind: h.kind, name: h.name }]));
  const pool = holders.rows.find((h) => h.kind === "pool");
  return {
    basis: settings.rows[0]?.basis ?? "percent",
    lines: lines.rows,
    holders: holderMap,
    classIds: new Set(classes.rows.map((c) => c.id)),
    poolHolderId: pool?.id ?? null,
    last: last.rows[0] ?? null,
  };
}

// The one option pool holder, made the first time the pool is set.
async function ensurePoolHolder(client: PoolClient, state: Locked, actorId: number): Promise<number> {
  if (state.poolHolderId !== null) return state.poolHolderId;
  const res = await client.query<{ id: number }>(
    `INSERT INTO cap_holders (name, kind, created_by) VALUES ('Option pool', 'pool', $1) RETURNING id`,
    [actorId]
  );
  state.poolHolderId = res.rows[0].id;
  state.holders.set(res.rows[0].id, { kind: "pool", name: "Option pool" });
  return res.rows[0].id;
}

function assertDateInOrder(state: Locked, happenedOn: string) {
  if (state.last && happenedOn < state.last.happened_on) {
    throw new RelationConflictError(`The date is before the latest entry's (${state.last.happened_on}): entries go in the order they happened.`);
  }
}

async function insertEvent(
  client: PoolClient,
  e: { kind: CapEventKind; happenedOn: string; basis: CapBasis; roundId: number | null; unitPrice: number | null; currency: string | null; note: string },
  lines: (LineDraft & { roundInvestorId?: number | null; convertibleId?: number | null })[],
  actorId: number
): Promise<number> {
  const ev = await client.query<{ id: number }>(
    `INSERT INTO cap_events (kind, happened_on, basis, round_id, unit_price, currency, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [e.kind, e.happenedOn, e.basis, e.roundId, e.unitPrice, e.currency, e.note, actorId]
  );
  const eventId = ev.rows[0].id;
  for (const l of lines) {
    await client.query(
      `INSERT INTO cap_lines (event_id, holder_id, instrument, class_id, units, amount, round_investor_id, convertible_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [eventId, l.holder_id, l.instrument, l.class_id, l.units, l.amount, l.roundInvestorId ?? null, l.convertibleId ?? null]
    );
  }
  return eventId;
}

// Records an entry typed in a form (everything but a funding round's
// issue). `parsedAs` is the basis its quantities were read in: refused if
// the cap table switched since.
export async function recordCapEvent(input: CapEventInput, parsedAs: CapBasis, actorId: number): Promise<number> {
  return withTransaction(async (client) => {
    const state = await lockLedger(client);
    if (input.kind !== "opening" && parsedAs !== state.basis) {
      throw new RelationConflictError("The cap table changed to shares since this was opened: reload the page and enter it again.");
    }
    if (input.kind === "opening" && state.last) throw new RelationConflictError("The cap table already has its opening holdings.");
    if (input.kind === "rebase" && state.basis === "shares") throw new RelationConflictError("The cap table is already share-based.");
    assertDateInOrder(state, input.happenedOn);
    const needsPool =
      (input.kind === "opening" && input.lines.some((l) => l.instrument === "pool")) || input.kind === "pool" || input.kind === "forfeit";
    if (needsPool) await ensurePoolHolder(client, state, actorId);
    // The opening's new holders are added with it.
    if (input.kind === "opening") {
      for (const line of input.lines) {
        if (line.instrument !== "shares" || line.holderId !== null || !line.newHolder) continue;
        const made = await client.query<{ id: number }>(
          `INSERT INTO cap_holders (name, kind, created_by) VALUES ($1, $2, $3) RETURNING id`,
          [line.newHolder.name, line.newHolder.kind, actorId]
        );
        line.holderId = made.rows[0].id;
        state.holders.set(made.rows[0].id, { kind: line.newHolder.kind, name: line.newHolder.name });
      }
    }
    const basis: CapBasis = input.kind === "opening" ? input.basis : input.kind === "rebase" ? "shares" : state.basis;
    const plan = planCapEvent(input, {
      basis: input.kind === "opening" ? input.basis : state.basis,
      holdings: holdingsOf(state.lines),
      holders: state.holders,
      classIds: state.classIds,
      poolHolderId: state.poolHolderId,
    });
    if (!plan.ok) throw new RelationConflictError(plan.error);
    // The switch to shares can leave every holding as it is (units already
    // whole shares adding up to the total typed): it's still recorded.
    if (plan.lines.length === 0 && input.kind !== "rebase") throw new RelationConflictError("That changes nothing on the cap table.");
    const eventId = await insertEvent(
      client,
      { kind: input.kind, happenedOn: input.happenedOn, basis, roundId: null, unitPrice: plan.unitPrice, currency: plan.currency, note: input.note },
      plan.lines,
      actorId
    );
    if (basis !== state.basis) await client.query(`UPDATE cap_settings SET basis = $1, updated_at = now() WHERE id`, [basis]);
    return eventId;
  });
}

export type RoundIssueInput = { classId: number; convertibleIds: number[]; happenedOn: string; note: string };

// A funding round's shares: every invested investor not on the cap table
// yet, at the round's price (fixed by its first issue), plus the SAFEs and
// notes picked to convert (at the round's first issue only). An investor
// with no holder yet gets one, linked to its Relations profile.
export async function issueRoundShares(roundId: number, input: RoundIssueInput, actorId: number): Promise<number | null> {
  return withTransaction(async (client) => {
    const state = await lockLedger(client);
    const roundRes = await client.query<{ id: number; name: string; round_type: string; currency: string; pre_money_valuation: string | null }>(
      `SELECT id, name, round_type, currency, pre_money_valuation::text AS pre_money_valuation FROM funding_rounds WHERE id = $1 FOR UPDATE`,
      [roundId]
    );
    const round = roundRes.rows[0];
    if (!round) return null;
    if (round.round_type !== "equity") throw new RelationConflictError("Only an equity round issues shares.");
    assertDateInOrder(state, input.happenedOn);
    const first = (
      await client.query<{ unit_price: string; basis: CapBasis; class_id: number | null }>(
        `SELECT e.unit_price::text AS unit_price, e.basis,
                (SELECT l.class_id FROM cap_lines l WHERE l.event_id = e.id AND l.class_id IS NOT NULL ORDER BY l.id LIMIT 1) AS class_id
         FROM cap_events e WHERE e.round_id = $1 ORDER BY e.id LIMIT 1`,
        [roundId]
      )
    ).rows[0];
    let classId = input.classId;
    if (first) {
      // Its price is per unit of the percent-based table: not comparable now.
      if (first.basis !== state.basis) {
        throw new RelationConflictError(
          "This round's first issue was before the switch to shares, so its price isn't per share: record the rest as new shares instead."
        );
      }
      if (input.convertibleIds.length > 0) throw new RelationConflictError("SAFEs and notes convert at the round's first issue only.");
      if (first.class_id !== null) classId = first.class_id;
    }
    if (!state.classIds.has(classId)) throw new RelationConflictError("That class no longer exists: reload the page.");
    const entries = (
      await client.query<{ id: number; org_id: number; name: string; amount: string | null; currency: string | null; holder_id: number | null }>(
        `SELECT ri.id, ri.org_id, inv.name, i.amount::text AS amount, i.currency, h.id AS holder_id
         FROM round_investors ri
         JOIN relation_orgs o ON o.id = ri.org_id
         JOIN investors inv ON inv.id = o.investor_id
         LEFT JOIN investments i ON i.id = ri.investment_id
         LEFT JOIN cap_holders h ON h.org_id = ri.org_id
         WHERE ri.round_id = $1 AND ri.stage = 'invested'
           AND NOT EXISTS (SELECT 1 FROM cap_lines l WHERE l.round_investor_id = ri.id)
         ORDER BY lower(inv.name), ri.id`,
        [roundId]
      )
    ).rows;
    const convertibles =
      input.convertibleIds.length === 0
        ? []
        : (
            await client.query<{
              id: number;
              holder_id: number;
              name: string;
              kind: CapConvertibleKind;
              currency: string;
              amount: string;
              valuation_cap: string | null;
              discount_pct: string | null;
              interest_pct: string | null;
              issued_on: string;
            }>(
              `SELECT c.id, c.holder_id, COALESCE(inv.name, h.name) AS name, c.kind, c.currency, c.amount::text AS amount,
                      c.valuation_cap::text AS valuation_cap, c.discount_pct::text AS discount_pct, c.interest_pct::text AS interest_pct,
                      c.issued_on::text AS issued_on
               FROM cap_convertibles c
               JOIN cap_holders h ON h.id = c.holder_id
               LEFT JOIN relation_orgs o ON o.id = h.org_id
               LEFT JOIN investors inv ON inv.id = o.investor_id
               WHERE c.id = ANY($1::int[]) AND NOT c.cancelled
                 AND NOT EXISTS (SELECT 1 FROM cap_lines l WHERE l.convertible_id = c.id)
               ORDER BY c.id`,
              [input.convertibleIds]
            )
          ).rows;
    if (convertibles.length !== input.convertibleIds.length) {
      throw new RelationConflictError("A SAFE or note picked has converted, been cancelled or removed since: reload the page.");
    }
    const plan = planRoundIssue({
      basis: state.basis,
      holdings: holdingsOf(state.lines),
      preMoney: round.pre_money_valuation === null ? null : Number(round.pre_money_valuation),
      roundCurrency: round.currency,
      fixedPrice: first ? Number(first.unit_price) : null,
      entries: entries.map((e) => ({
        ref: e.id,
        holder_id: e.holder_id,
        name: e.name,
        amount: e.amount === null ? null : Number(e.amount),
        currency: e.currency,
      })),
      convertibles,
      onDate: input.happenedOn,
    });
    if (!plan.ok) throw new RelationConflictError(plan.error);
    if (plan.lines.length === 0) {
      const why = plan.skipped.length > 0 ? ` (${plan.skipped.map((s) => `${s.name}: ${s.reason}`).join("; ")})` : "";
      throw new RelationConflictError(`Nothing to issue: no invested investor in this round is waiting for shares${why}.`);
    }
    const lines: (LineDraft & { roundInvestorId?: number | null; convertibleId?: number | null })[] = [];
    for (const l of plan.lines) {
      let holderId = l.holder_id;
      if (l.source === "investor" && holderId === null) {
        const entry = entries.find((e) => e.id === l.ref);
        const made = await client.query<{ id: number }>(
          `INSERT INTO cap_holders (name, kind, org_id, created_by) VALUES ($1, 'investor', $2, $3) RETURNING id`,
          [l.name, entry?.org_id ?? null, actorId]
        );
        holderId = made.rows[0].id;
      }
      lines.push({
        holder_id: holderId as number,
        instrument: "shares",
        class_id: classId,
        units: l.units,
        amount: l.amount,
        roundInvestorId: l.source === "investor" ? l.ref : null,
        convertibleId: l.source === "convertible" ? l.ref : null,
      });
    }
    return insertEvent(
      client,
      { kind: "round", happenedOn: input.happenedOn, basis: state.basis, roundId, unitPrice: plan.price, currency: round.currency, note: input.note },
      lines,
      actorId
    );
  });
}

// Undoes the latest entry only, so the record reads as it happened. The
// basis goes back to what the entry before it had.
export async function undoLatestCapEvent(eventId: number): Promise<{ kind: CapEventKind } | null> {
  return withTransaction(async (client) => {
    const state = await lockLedger(client);
    const target = await client.query<{ id: number; kind: CapEventKind }>(`SELECT id, kind FROM cap_events WHERE id = $1`, [eventId]);
    if (!target.rows[0]) return null;
    if (!state.last || state.last.id !== eventId) {
      throw new RelationConflictError("Only the latest entry can be undone: undo the later ones first.");
    }
    await client.query(`DELETE FROM cap_events WHERE id = $1`, [eventId]);
    const before = await client.query<{ basis: CapBasis }>(`SELECT basis FROM cap_events ORDER BY id DESC LIMIT 1`);
    await client.query(`UPDATE cap_settings SET basis = $1, updated_at = now() WHERE id`, [before.rows[0]?.basis ?? "percent"]);
    return { kind: target.rows[0].kind };
  });
}

// ---- Holders ----

async function assertInvestorOrg(orgId: number, exceptHolderId: number | null): Promise<string> {
  const org = await query<{ name: string | null }>(
    `SELECT inv.name FROM relation_orgs o LEFT JOIN investors inv ON inv.id = o.investor_id WHERE o.id = $1`,
    [orgId]
  );
  if (!org.rows[0]) throw new RelationConflictError("That investor no longer exists: reload the page.");
  if (org.rows[0].name === null) throw new RelationConflictError("Only an investor can be linked (not a government body).");
  const taken = await query(`SELECT 1 FROM cap_holders WHERE org_id = $1 AND ($2::int IS NULL OR id <> $2)`, [orgId, exceptHolderId]);
  if ((taken.rowCount ?? 0) > 0) throw new RelationConflictError("That investor is already a holder on the cap table.");
  return org.rows[0].name;
}

async function getCapHolder(id: number): Promise<CapHolderRow | null> {
  const res = await query<CapHolderRow>(`${HOLDER_SELECT} WHERE h.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function createCapHolder(input: CapHolderInput, actorId: number): Promise<CapHolderRow> {
  const name = input.orgId !== null ? await assertInvestorOrg(input.orgId, null) : input.name;
  const res = await query<{ id: number }>(
    `INSERT INTO cap_holders (name, kind, org_id, notes, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [name, input.kind, input.orgId, input.notes, actorId]
  );
  return (await getCapHolder(res.rows[0].id)) as CapHolderRow;
}

export async function updateCapHolder(id: number, input: CapHolderInput): Promise<CapHolderRow | null> {
  const current = await getCapHolder(id);
  if (!current) return null;
  if (current.kind === "pool") throw new RelationConflictError("The option pool isn't edited: change it with an entry.");
  const name = input.orgId !== null ? await assertInvestorOrg(input.orgId, id) : input.name;
  await query(`UPDATE cap_holders SET name = $2, kind = $3, org_id = $4, notes = $5, updated_at = now() WHERE id = $1`, [
    id,
    name,
    input.kind,
    input.orgId,
    input.notes,
  ]);
  return getCapHolder(id);
}

// Only a holder with nothing on the cap table: entries and convertibles keep theirs.
export async function deleteCapHolder(id: number): Promise<boolean> {
  const c = (
    await query<{ lines: number; convertibles: number }>(
      `SELECT (SELECT COUNT(DISTINCT event_id)::int FROM cap_lines WHERE holder_id = $1) AS lines,
              (SELECT COUNT(*)::int FROM cap_convertibles WHERE holder_id = $1) AS convertibles`,
      [id]
    )
  ).rows[0];
  assertNothingUnder("holder", [
    { count: c.lines, one: "entry on the cap table", many: "entries on the cap table" },
    { count: c.convertibles, one: "SAFE or note", many: "SAFEs or notes" },
  ]);
  const res = await query(`DELETE FROM cap_holders WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// ---- Share classes ----

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "23505";
}

export async function createCapClass(input: CapClassInput, actorId: number): Promise<number> {
  try {
    const res = await query<{ id: number }>(
      `INSERT INTO cap_classes (name, kind, liquidation_multiple, participating, notes, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [input.name, input.kind, input.liquidationMultiple, input.participating, input.notes, actorId]
    );
    return res.rows[0].id;
  } catch (err) {
    if (isUniqueViolation(err)) throw new RelationConflictError("A class with that name already exists.");
    throw err;
  }
}

export async function updateCapClass(id: number, input: CapClassInput): Promise<boolean> {
  try {
    const res = await query(
      `UPDATE cap_classes SET name = $2, kind = $3, liquidation_multiple = $4, participating = $5, notes = $6, updated_at = now() WHERE id = $1`,
      [id, input.name, input.kind, input.liquidationMultiple, input.participating, input.notes]
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err) {
    if (isUniqueViolation(err)) throw new RelationConflictError("A class with that name already exists.");
    throw err;
  }
}

// Refused while shares are in it, and for the last class.
export async function deleteCapClass(id: number): Promise<boolean> {
  const c = (
    await query<{ used: number; total: number }>(
      `SELECT (SELECT COUNT(DISTINCT event_id)::int FROM cap_lines WHERE class_id = $1) AS used, (SELECT COUNT(*)::int FROM cap_classes) AS total`,
      [id]
    )
  ).rows[0];
  assertNothingUnder("class", [{ count: c.used, one: "entry on the cap table", many: "entries on the cap table" }]);
  if (c.total <= 1) throw new RelationConflictError("The cap table needs at least one class.");
  const res = await query(`DELETE FROM cap_classes WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// ---- SAFEs and convertible notes ----

async function assertHolderTakesConvertible(holderId: number) {
  const h = await query<{ kind: CapHolderKind }>(`SELECT kind FROM cap_holders WHERE id = $1`, [holderId]);
  if (!h.rows[0]) throw new RelationConflictError("That holder no longer exists: reload the page.");
  if (h.rows[0].kind === "pool") throw new RelationConflictError("The option pool can't hold a SAFE or note.");
}

const CONVERTIBLE_PARAMS = (c: CapConvertibleInput) => [
  c.holderId,
  c.kind,
  c.currency,
  c.amount,
  c.valuationCap,
  c.discountPct,
  c.interestPct,
  c.issuedOn,
  c.maturityOn,
  c.cancelled,
  c.notes,
];

export async function createCapConvertible(input: CapConvertibleInput, actorId: number): Promise<CapConvertibleRow> {
  await assertHolderTakesConvertible(input.holderId);
  const res = await query<{ id: number }>(
    `INSERT INTO cap_convertibles (holder_id, kind, currency, amount, valuation_cap, discount_pct, interest_pct, issued_on, maturity_on, cancelled, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [...CONVERTIBLE_PARAMS(input), actorId]
  );
  return (await getCapConvertible(res.rows[0].id)) as CapConvertibleRow;
}

// Its terms are fixed once it has converted (undo the round's issue first).
export async function updateCapConvertible(id: number, input: CapConvertibleInput): Promise<CapConvertibleRow | null> {
  const current = await getCapConvertible(id);
  if (!current) return null;
  if (current.converted_event_id !== null) throw new RelationConflictError("It has converted: undo that funding round entry first to change it.");
  await assertHolderTakesConvertible(input.holderId);
  await query(
    `UPDATE cap_convertibles SET holder_id = $1, kind = $2, currency = $3, amount = $4, valuation_cap = $5, discount_pct = $6, interest_pct = $7,
       issued_on = $8, maturity_on = $9, cancelled = $10, notes = $11, updated_at = now()
     WHERE id = $12`,
    [...CONVERTIBLE_PARAMS(input), id]
  );
  return getCapConvertible(id);
}

export async function deleteCapConvertible(id: number): Promise<boolean> {
  const current = await getCapConvertible(id);
  if (!current) return false;
  if (current.converted_event_id !== null) throw new RelationConflictError("It has converted: undo that funding round entry first to remove it.");
  await query(`DELETE FROM cap_convertibles WHERE id = $1`, [id]);
  return true;
}

// Investors in Relations a holder can be linked to.
export async function listCapInvestorOptions(): Promise<{ id: number; name: string }[]> {
  const res = await query<{ id: number; name: string }>(
    `SELECT o.id, inv.name FROM relation_orgs o JOIN investors inv ON inv.id = o.investor_id ORDER BY lower(inv.name), o.id`
  );
  return res.rows;
}

// A round's place on the cap table, for its page: its issues and how many
// invested investors aren't on the cap table yet.
export async function roundCapSummary(roundId: number): Promise<{ issues: { happened_on: string; unit_price: string | null }[]; waiting: number }> {
  const [issues, waiting] = await Promise.all([
    query<{ happened_on: string; unit_price: string | null }>(
      `SELECT happened_on::text AS happened_on, unit_price::text AS unit_price FROM cap_events WHERE round_id = $1 ORDER BY id`,
      [roundId]
    ),
    query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM round_investors ri
       WHERE ri.round_id = $1 AND ri.stage = 'invested' AND NOT EXISTS (SELECT 1 FROM cap_lines l WHERE l.round_investor_id = ri.id)`,
      [roundId]
    ),
  ]);
  return { issues: issues.rows, waiting: waiting.rows[0].n };
}

// ---- What other parts of Relations ask ----

// How many issues a round has on the cap table (its valuation and type stay
// as they were while it has any).
export async function roundCapIssueCount(roundId: number): Promise<number> {
  const res = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM cap_events WHERE round_id = $1`, [roundId]);
  return res.rows[0].n;
}

// Whether a round entry's shares are on the cap table.
export async function roundEntryOnCapTable(entryId: number): Promise<boolean> {
  const res = await query(`SELECT 1 FROM cap_lines WHERE round_investor_id = $1`, [entryId]);
  return (res.rowCount ?? 0) > 0;
}

// How many cap table entries and convertibles an investor's holder has.
export async function orgCapRecords(orgId: number): Promise<{ entries: number; convertibles: number }> {
  const res = await query<{ entries: number; convertibles: number }>(
    `SELECT (SELECT COUNT(DISTINCT l.event_id)::int FROM cap_lines l JOIN cap_holders h ON h.id = l.holder_id WHERE h.org_id = $1) AS entries,
            (SELECT COUNT(*)::int FROM cap_convertibles c JOIN cap_holders h ON h.id = c.holder_id WHERE h.org_id = $1) AS convertibles`,
    [orgId]
  );
  return res.rows[0];
}
