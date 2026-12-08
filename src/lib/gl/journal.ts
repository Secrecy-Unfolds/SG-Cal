import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import { resolveHistoricalRate } from "@/lib/currencyDisplay";
import { listCurrencies } from "@/lib/currencies";
import { isDateInClosedPeriod } from "@/lib/periodClosing";
import { goneMessage } from "@/lib/notFound";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { GlError } from "@/lib/gl/errors";
import {
  entryNumber,
  toBaseAmounts,
  validateEntryLines,
  type GlEntryDetail,
  type GlEntryRow,
  type GlLineInput,
  type GlLineRow,
  type TrialBalance,
  type TrialBalanceRow,
} from "@/lib/gl/glDisplay";

// The journal (0.5.43, docs/erp-v6-roadmap.md "F4 build plan"). Posting and
// reversing are the only writes: the database refuses edits and deletes of
// posted entries, and refuses any entry that doesn't balance in the base
// currency (db/schema.sql's gl_* triggers). Who may post is the route's
// check (the Super Admin, for manual entries); this file checks the entry.

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export type GlPostLine = GlLineInput & {
  departmentId?: number | null;
  projectId?: number | null;
  teamId?: number | null;
};

export type GlPostInput = {
  date: string;
  description: string;
  currency: string;
  lines: readonly GlPostLine[];
  // What posted it; a manual entry when left out.
  source?: { type: string; id?: number | null; event?: string };
  actor: { id: number | null; username: string };
  // Only converting history (slice 3) re-creates entries inside periods
  // that are already closed: those amounts are already in the closed books.
  allowClosedPeriod?: boolean;
};

// The rate from the entry's currency to the base currency for its month
// (the exchange-rate history), 1 for the base currency itself.
async function rateToBase(currency: string, date: string): Promise<number> {
  const base = await getBaseCurrency();
  if (currency === base) return 1;
  const rate = resolveHistoricalRate(currency, date, await getExchangeRateSnapshot());
  if (rate === null || !(rate > 0)) {
    throw new GlError(
      `There's no exchange rate from ${currency} to ${base} for ${date.slice(0, 7)}. Add one under Settings → Exchange rates first.`,
      409
    );
  }
  return rate;
}

type LineRow = {
  accountId: number;
  description: string;
  currency: string;
  debit: number;
  credit: number;
  rate: number;
  debitBase: number;
  creditBase: number;
  departmentId: number | null;
  projectId: number | null;
  teamId: number | null;
};

async function insertEntry(
  client: PoolClient,
  header: {
    date: string;
    description: string;
    sourceType: string;
    sourceId: number | null;
    sourceEvent: string;
    reversesEntryId: number | null;
    actor: { id: number | null; username: string };
  },
  lines: readonly LineRow[]
): Promise<number> {
  const res = await client.query<{ id: number }>(
    `INSERT INTO gl_journal_entries
       (entry_date, description, source_type, source_id, source_event, reverses_entry_id, created_by, created_by_username)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      header.date,
      header.description,
      header.sourceType,
      header.sourceId,
      header.sourceEvent,
      header.reversesEntryId,
      header.actor.id,
      header.actor.username,
    ]
  );
  const id = res.rows[0].id;
  await client.query(
    `INSERT INTO gl_journal_lines
       (entry_id, line_no, account_id, description, currency, debit, credit, rate_to_base,
        debit_base, credit_base, department_id, project_id, team_id)
     SELECT $1, s.line_no, s.account_id, s.description, s.currency, s.debit, s.credit, s.rate,
            s.debit_base, s.credit_base, s.department_id, s.project_id, s.team_id
     FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::numeric[],
                 $9::numeric[], $10::numeric[], $11::int[], $12::int[], $13::int[])
       AS s(line_no, account_id, description, currency, debit, credit, rate, debit_base, credit_base,
            department_id, project_id, team_id)`,
    [
      id,
      lines.map((_, i) => i + 1),
      lines.map((l) => l.accountId),
      lines.map((l) => l.description),
      lines.map((l) => l.currency),
      lines.map((l) => l.debit),
      lines.map((l) => l.credit),
      lines.map((l) => l.rate),
      lines.map((l) => l.debitBase),
      lines.map((l) => l.creditBase),
      lines.map((l) => l.departmentId),
      lines.map((l) => l.projectId),
      lines.map((l) => l.teamId),
    ]
  );
  return id;
}

function optionalId(value: number | null | undefined): number | null {
  return Number.isInteger(value) && (value as number) > 0 ? (value as number) : null;
}

// Posts one balanced entry and answers its id. Every line is in
// `input.currency`; its base amounts use that month's rate. Pass `client`
// to post inside a transaction the caller already holds, so the entry and
// whatever it records commit together.
export async function postJournalEntry(input: GlPostInput, client?: PoolClient): Promise<number> {
  if (!isValidIsoDate(input.date)) throw new GlError("Choose a valid date.");
  const description = (input.description ?? "").trim();
  if (description.length > 500) throw new GlError("A description can be at most 500 characters.");
  const lineError = validateEntryLines(input.lines);
  if (lineError) throw new GlError(lineError);

  const currency = (input.currency ?? "").trim().toUpperCase();
  const [base, currencies] = await Promise.all([getBaseCurrency(), listCurrencies()]);
  if (currency !== base && !currencies.includes(currency)) throw new GlError(`${currency || "That"} isn't a currency the app knows.`);

  if (!input.allowClosedPeriod && (await isDateInClosedPeriod(input.date))) {
    throw new GlError("That date is inside a closed period. Reopen the period first, or date the entry later.", 409);
  }

  const accountIds = [...new Set(input.lines.map((l) => l.accountId))];
  const accounts = await query<{ id: number; code: string; is_group: boolean; is_active: boolean }>(
    `SELECT id, code, is_group, is_active FROM gl_accounts WHERE id = ANY($1::int[])`,
    [accountIds]
  );
  for (const id of accountIds) {
    const a = accounts.rows.find((x) => x.id === id);
    if (!a) throw new GlError("One of the accounts no longer exists. Reload and choose again.", 409);
    if (a.is_group) throw new GlError(`Account ${a.code} is a group heading. Post to an account under it.`);
    if (!a.is_active) throw new GlError(`Account ${a.code} is inactive.`);
  }

  const rate = await rateToBase(currency, input.date);
  const baseAmounts = toBaseAmounts(input.lines, rate);
  const lines: LineRow[] = input.lines.map((l, i) => ({
    accountId: l.accountId,
    description: (l.description ?? "").trim().slice(0, 300),
    currency,
    debit: l.debit,
    credit: l.credit,
    rate,
    debitBase: baseAmounts[i].debitBase,
    creditBase: baseAmounts[i].creditBase,
    departmentId: optionalId(l.departmentId),
    projectId: optionalId(l.projectId),
    teamId: optionalId(l.teamId),
  }));
  const header = {
    date: input.date,
    description,
    sourceType: input.source?.type ?? "manual",
    sourceId: input.source?.id ?? null,
    sourceEvent: input.source?.event ?? "",
    reversesEntryId: null,
    actor: input.actor,
  };
  return client ? insertEntry(client, header, lines) : withTransaction((c) => insertEntry(c, header, lines));
}

const ENTRY_SELECT = `
  SELECT e.id, e.entry_date, e.description, e.source_type, e.source_id, e.source_event,
         e.reverses_entry_id,
         (SELECT r.id FROM gl_journal_entries r WHERE r.reverses_entry_id = e.id) AS reversed_by_entry_id,
         e.created_by_username,
         to_char(e.created_at AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24:MI') AS created_at,
         agg.currency, agg.total, agg.total_base, agg.line_count
  FROM gl_journal_entries e
  JOIN LATERAL (
    SELECT MIN(l.currency) AS currency, SUM(l.debit) AS total, SUM(l.debit_base) AS total_base,
           COUNT(*)::int AS line_count
    FROM gl_journal_lines l WHERE l.entry_id = e.id
  ) agg ON true
`;

export type JournalFilters = { from?: string | null; to?: string | null; accountId?: number | null };

export async function listJournalEntriesPage(
  filters: JournalFilters = {},
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<GlEntryRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const select = ENTRY_SELECT.replace("FROM gl_journal_entries e", ", COUNT(*) OVER() AS total_count FROM gl_journal_entries e");
  const res = await query<GlEntryRow & { total_count: string }>(
    `${select}
     WHERE ($1::date IS NULL OR e.entry_date >= $1::date)
       AND ($2::date IS NULL OR e.entry_date <= $2::date)
       AND ($3::int IS NULL OR EXISTS (SELECT 1 FROM gl_journal_lines x WHERE x.entry_id = e.id AND x.account_id = $3::int))
     ORDER BY e.entry_date DESC, e.id DESC
     LIMIT $4 OFFSET $5`,
    [
      isValidIsoDate(filters.from) ? filters.from : null,
      isValidIsoDate(filters.to) ? filters.to : null,
      optionalId(filters.accountId),
      limit,
      offset,
    ]
  );
  return fromWindowedRows(res.rows);
}

export async function getJournalEntry(id: number): Promise<GlEntryDetail | null> {
  const head = await query<GlEntryRow>(`${ENTRY_SELECT} WHERE e.id = $1`, [id]);
  if (!head.rows[0]) return null;
  const lines = await query<GlLineRow>(
    `SELECT l.id, l.line_no, l.account_id, a.code AS account_code, a.name AS account_name, l.description,
            l.currency, l.debit, l.credit, l.rate_to_base, l.debit_base, l.credit_base,
            l.department_id, l.project_id, l.team_id
     FROM gl_journal_lines l JOIN gl_accounts a ON a.id = l.account_id
     WHERE l.entry_id = $1 ORDER BY l.line_no`,
    [id]
  );
  return { ...head.rows[0], lines: lines.rows };
}

// A reversing entry: the same lines with debits and credits swapped, at the
// original's own rate and base amounts, so the two cancel exactly. An entry
// is reversed at most once (a unique index), and a reversal isn't reversed
// again; to put something back, post a new entry. Pass `client` to reverse
// inside a transaction the caller already holds (lib/gl/postings.ts reverses
// and re-posts a changed source together).
export async function reverseJournalEntry(
  id: number,
  // allowClosedPeriod (0.5.82): only reopening a year-end close, whose
  // reversal is dated 31 December even when a month of that year is closed.
  input: { date: unknown; reason: unknown; actor: { id: number | null; username: string }; allowClosedPeriod?: boolean },
  client?: PoolClient
): Promise<number> {
  const original = await getJournalEntry(id);
  if (!original) throw new GlError(goneMessage("journal entry"), 404);
  if (original.reverses_entry_id !== null) {
    throw new GlError("This entry is itself a reversal. To put the amounts back, post a new entry.", 409);
  }
  if (original.reversed_by_entry_id !== null) {
    throw new GlError(`This entry was already reversed by ${entryNumber(original.reversed_by_entry_id)}.`, 409);
  }
  if (!isValidIsoDate(input.date)) throw new GlError("Choose a valid date for the reversal.");
  const date = input.date;
  if (date < original.entry_date) throw new GlError("A reversal can't be dated before the entry it reverses.");
  if (!input.allowClosedPeriod && (await isDateInClosedPeriod(date))) {
    throw new GlError("That date is inside a closed period. Reopen the period first, or date the reversal later.", 409);
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new GlError("Say why the entry is being reversed.");
  if (reason.length > 300) throw new GlError("The reason can be at most 300 characters.");

  const lines: LineRow[] = original.lines.map((l) => ({
    accountId: l.account_id,
    description: l.description,
    currency: l.currency,
    debit: Number(l.credit),
    credit: Number(l.debit),
    rate: Number(l.rate_to_base),
    debitBase: Number(l.credit_base),
    creditBase: Number(l.debit_base),
    departmentId: l.department_id,
    projectId: l.project_id,
    teamId: l.team_id,
  }));
  const header = {
    date,
    description: `Reversal of ${entryNumber(original.id)}: ${reason}`,
    sourceType: "reversal",
    sourceId: original.id,
    sourceEvent: "",
    reversesEntryId: original.id,
    actor: input.actor,
  };
  try {
    return client ? await insertEntry(client, header, lines) : await withTransaction((c) => insertEntry(c, header, lines));
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new GlError("This entry was reversed a moment ago by someone else.", 409);
    }
    throw err;
  }
}

// Every account's balance at the end of `asOf`, in the base currency, on the
// side it falls: a debit balance in the debit column, a credit balance in the
// credit column. The two totals are equal whenever every entry balances.
export async function trialBalance(asOf: string): Promise<TrialBalance> {
  if (!isValidIsoDate(asOf)) throw new GlError("Choose a valid date.");
  const [res, baseCurrency] = await Promise.all([
    query<{ account_id: number; code: string; name: string; account_type: TrialBalanceRow["account_type"]; net: string }>(
      `SELECT a.id AS account_id, a.code, a.name, a.account_type,
              SUM(l.debit_base) - SUM(l.credit_base) AS net
       FROM gl_journal_lines l
       JOIN gl_journal_entries e ON e.id = l.entry_id
       JOIN gl_accounts a ON a.id = l.account_id
       WHERE e.entry_date <= $1::date
       GROUP BY a.id, a.code, a.name, a.account_type
       ORDER BY a.code`,
      [asOf]
    ),
    getBaseCurrency(),
  ]);
  let debitTh = 0;
  let creditTh = 0;
  const rows: TrialBalanceRow[] = [];
  for (const r of res.rows) {
    const th = Math.round(parseFloat(r.net) * 1000);
    if (th === 0) continue;
    if (th > 0) debitTh += th;
    else creditTh += -th;
    rows.push({
      account_id: r.account_id,
      code: r.code,
      name: r.name,
      account_type: r.account_type,
      debit: th > 0 ? th / 1000 : 0,
      credit: th < 0 ? -th / 1000 : 0,
    });
  }
  return { asOf, baseCurrency, rows, totalDebit: debitTh / 1000, totalCredit: creditTh / 1000 };
}
