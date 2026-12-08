import { query, runInTransaction } from "@/lib/db";
import { getBaseCurrency } from "@/lib/settings";
import { toMuscatDateInput } from "@/lib/time";
import { formatMoney } from "@/lib/procurementDisplay";
import { GlError } from "@/lib/gl/errors";
import { postJournalEntry, reverseJournalEntry } from "@/lib/gl/journal";
import { listGlWaiting } from "@/lib/gl/postings";
import { historyStatus } from "@/lib/gl/history";
import { YEAR_END_SOURCE, yearEndLines, type YearEndBalance, type YearEndLine } from "@/lib/gl/yearEndDisplay";

// The year-end close (0.5.82, docs/erp-v6-roadmap.md "Year-end close to
// retained earnings"; the user's answers 2026-12-06, "1 1 1 1"):
// - one entry dated 31 December brings income and expenses to zero, the
//   year's profit or loss into Retained earnings;
// - closing also closes 1 January–31 December; reopening the year reverses
//   the entry and reopens that period;
// - unfinished work refuses it, listed (blockers);
// - Super Admin only (the routes' glWriter).
// Years close in order, and only once they've ended.

export type YearClosingRow = {
  id: number;
  year: number;
  entry_id: number | null;
  closed_period_id: number;
  profit: string;
  closed_by_username: string;
  closed_at: Date;
  reopened_by_username: string | null;
  reopened_at: Date | null;
  reversal_entry_id: number | null;
};

export type YearEndStatus = {
  year: number;
  baseCurrency: string;
  closing: YearClosingRow | null; // the live close, if the year is closed
  // What the close would post now (or did post, when closed: then these
  // are the balances before it).
  preview: { profit: number; accounts: { code: string; name: string; amount: number }[] };
  blockers: string[];
  warnings: string[];
};

const yearEndDate = (year: number) => `${year}-12-31`;

export async function listYearClosings(): Promise<YearClosingRow[]> {
  const res = await query<YearClosingRow>(
    `SELECT id, year, entry_id, closed_period_id, profit, closed_by_username, closed_at,
            reopened_by_username, reopened_at, reversal_entry_id
     FROM gl_year_closings ORDER BY year DESC, id DESC`
  );
  return res.rows;
}

async function liveClosing(year: number): Promise<YearClosingRow | null> {
  const res = await query<YearClosingRow>(
    `SELECT id, year, entry_id, closed_period_id, profit, closed_by_username, closed_at,
            reopened_by_username, reopened_at, reversal_entry_id
     FROM gl_year_closings WHERE year = $1 AND reopened_at IS NULL`,
    [year]
  );
  return res.rows[0] ?? null;
}

// Income and expense accounts' base balances as at 31 December, leaving
// out every close of this year and their reversals: the live one, so a
// closed year previews what it closed, and reopened ones, whose entry and
// reversal add up to nothing anyway. An earlier year's close stays in
// (it zeroed that year).
async function balancesAt(year: number): Promise<(YearEndBalance & { isActive: boolean })[]> {
  const res = await query<{ id: number; code: string; name: string; is_active: boolean; balance: string }>(
    `SELECT a.id, a.code, a.name, a.is_active, (SUM(l.debit_base) - SUM(l.credit_base))::text AS balance
     FROM gl_journal_lines l
     JOIN gl_journal_entries e ON e.id = l.entry_id
     JOIN gl_accounts a ON a.id = l.account_id
     WHERE a.account_type IN ('income', 'expense') AND e.entry_date <= $1
       AND NOT (e.source_type = $2 AND e.source_id = $3)
       AND NOT (e.source_type = 'reversal' AND EXISTS (
                SELECT 1 FROM gl_journal_entries o WHERE o.id = e.reverses_entry_id AND o.source_type = $2 AND o.source_id = $3))
     GROUP BY a.id, a.code, a.name, a.is_active
     HAVING SUM(l.debit_base) <> SUM(l.credit_base)
     ORDER BY a.code`,
    [yearEndDate(year), YEAR_END_SOURCE, year]
  );
  return res.rows.map((r) => ({
    accountId: r.id,
    code: r.code,
    name: r.name,
    isActive: r.is_active,
    balanceTh: Math.round(parseFloat(r.balance) * 1000),
  }));
}

async function systemAccount(key: string): Promise<{ id: number; code: string; name: string; is_active: boolean } | null> {
  const res = await query<{ id: number; code: string; name: string; is_active: boolean }>(
    `SELECT id, code, name, is_active FROM gl_accounts WHERE system_key = $1`,
    [key]
  );
  return res.rows[0] ?? null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Everything the page shows, and what the close checks again under its lock.
async function statusOf(year: number): Promise<{ status: YearEndStatus; lines: YearEndLine[] }> {
  const end = yearEndDate(year);
  const today = toMuscatDateInput(new Date());
  const [baseCurrency, closing, balances, retained, suspense, waiting, history, pending, later] = await Promise.all([
    getBaseCurrency(),
    liveClosing(year),
    balancesAt(year),
    systemAccount("retained_earnings"),
    systemAccount("suspense"),
    listGlWaiting(),
    historyStatus(),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM accounting_transactions WHERE status = 'pending' AND date <= $1`, [end]),
    query<{ year: number }>(`SELECT year FROM gl_year_closings WHERE reopened_at IS NULL AND year > $1 ORDER BY year DESC LIMIT 1`, [year]),
  ]);
  const blockers: string[] = [];
  const warnings: string[] = [];
  const money = (n: number) => formatMoney(n, baseCurrency);

  if (!closing) {
    if (today <= end) blockers.push(`${year} hasn't ended yet. It can be closed from 1 January ${year + 1}.`);
    if (later.rows[0]) blockers.push(`${later.rows[0].year} is closed. Years close in order: reopen ${later.rows[0].year} first.`);
    const waitingHere = waiting.filter((w) => w.date === null || w.date <= end).length;
    if (waitingHere > 0) {
      blockers.push(`${plural(waitingHere, "record", "records")} dated in or before ${year} ${waitingHere === 1 ? "is" : "are"} waiting to post to the ledger (General Ledger → Waiting to post).`);
    }
    if (pending.rows[0].n > 0) {
      blockers.push(`${plural(pending.rows[0].n, "expense", "expenses")} dated in or before ${year} ${pending.rows[0].n === 1 ? "is" : "are"} still waiting for approval.`);
    }
    if (suspense) {
      const s = await query<{ balance: string }>(
        `SELECT COALESCE(SUM(l.debit_base) - SUM(l.credit_base), 0)::text AS balance
         FROM gl_journal_lines l JOIN gl_journal_entries e ON e.id = l.entry_id
         WHERE l.account_id = $1 AND e.entry_date <= $2`,
        [suspense.id, end]
      );
      const bal = parseFloat(s.rows[0].balance);
      if (Math.round(bal * 1000) !== 0) {
        blockers.push(`${suspense.code} ${suspense.name} has ${money(Math.abs(bal))} on 31 December ${year}. Move it to the right accounts first.`);
      }
    }
    // 0.5.86 (A7): once depreciation is started, December's has to be in
    // before the year closes (the nightly job posts it on 1 January).
    const since = await query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'depreciation_since'`);
    if (since.rows[0] && since.rows[0].value < end) {
      const run = await query(`SELECT 1 FROM depreciation_runs WHERE period_end = $1`, [end]);
      if (run.rows.length === 0) {
        blockers.push(`December ${year}'s depreciation hasn't posted yet (General Ledger → Fixed assets: "Post due depreciation now").`);
      }
    }
    if (!retained) blockers.push("The chart has no Retained earnings account.");
    else if (!retained.is_active) blockers.push(`${retained.code} ${retained.name} is inactive. Make it active to close the year.`);
    const inactive = balances.filter((b) => !b.isActive);
    if (inactive.length > 0) {
      blockers.push(`Inactive accounts still have a balance: ${inactive.map((b) => `${b.code} ${b.name}`).join(", ")}. Make them active to close the year.`);
    }
    const unconverted = Math.max(0, history.records - history.inJournal);
    if (unconverted > 0) {
      warnings.push(
        `${plural(unconverted, "older record was", "older records were")} never converted into the ledger (General Ledger → Convert history), so ${unconverted === 1 ? "it isn't" : "they aren't"} in these figures.`
      );
    }
  } else if (later.rows[0]) {
    blockers.push(`${later.rows[0].year} is closed. Reopen it before ${year}.`);
  }

  const { lines, profit } = yearEndLines(balances, retained?.id ?? 0, year);
  return {
    status: {
      year,
      baseCurrency,
      closing,
      preview: { profit, accounts: balances.map((b) => ({ code: b.code, name: b.name, amount: -b.balanceTh / 1000 })) },
      blockers,
      warnings,
    },
    lines,
  };
}

export async function yearEndStatus(year: number): Promise<YearEndStatus> {
  return (await statusOf(year)).status;
}

// Two closes or reopens at once could each pass the checks; one at a time.
const LOCK_SQL = `SELECT pg_advisory_xact_lock(hashtext('gl_year_end'))`;

export async function closeYear(year: number, actor: { id: number; username: string }): Promise<YearClosingRow> {
  return runInTransaction(async () => {
    await query(LOCK_SQL);
    const { status, lines } = await statusOf(year);
    if (status.closing) throw new GlError(`${year} is already closed.`, 409);
    if (status.blockers.length > 0) throw new GlError(status.blockers.join(" "), 409);
    const entryId =
      lines.length > 0
        ? await postJournalEntry({
            date: yearEndDate(year),
            description: `Year-end close ${year}: income and expenses to Retained earnings`,
            currency: status.baseCurrency,
            lines,
            source: { type: YEAR_END_SOURCE, id: year, event: "closed" },
            actor,
            // A month of the year may already be closed on its own.
            allowClosedPeriod: true,
          })
        : null;
    const period = await query<{ id: number }>(
      `INSERT INTO closed_periods (period_start, period_end, label, closed_by) VALUES ($1, $2, $3, $4) RETURNING id`,
      [`${year}-01-01`, yearEndDate(year), `Year ${year} (year-end close)`, actor.id]
    );
    const row = await query<YearClosingRow>(
      `INSERT INTO gl_year_closings (year, entry_id, closed_period_id, profit, closed_by, closed_by_username)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, year, entry_id, closed_period_id, profit, closed_by_username, closed_at,
                 reopened_by_username, reopened_at, reversal_entry_id`,
      [year, entryId, period.rows[0].id, status.preview.profit, actor.id, actor.username]
    );
    return { result: row.rows[0], commit: true };
  });
}

export async function reopenYear(year: number, actor: { id: number; username: string }): Promise<void> {
  await runInTransaction(async () => {
    await query(LOCK_SQL);
    const closing = await liveClosing(year);
    if (!closing) throw new GlError(`${year} isn't closed.`, 409);
    const later = await query<{ year: number }>(`SELECT year FROM gl_year_closings WHERE reopened_at IS NULL AND year > $1 ORDER BY year DESC LIMIT 1`, [
      year,
    ]);
    if (later.rows[0]) throw new GlError(`${later.rows[0].year} is closed. Reopen it before ${year}.`, 409);
    await query(`UPDATE closed_periods SET reopened_by = $1, reopened_at = now() WHERE id = $2 AND reopened_at IS NULL`, [actor.id, closing.closed_period_id]);
    const reversalId = closing.entry_id
      ? await reverseJournalEntry(closing.entry_id, {
          date: yearEndDate(year),
          reason: `year ${year} reopened by ${actor.username}`,
          actor,
          allowClosedPeriod: true,
        })
      : null;
    await query(
      `UPDATE gl_year_closings SET reopened_by = $1, reopened_by_username = $2, reopened_at = now(), reversal_entry_id = $3 WHERE id = $4`,
      [actor.id, actor.username, reversalId, closing.id]
    );
    return { result: undefined, commit: true };
  });
}

// The closed period a live year-end close made, if `periodId` is one: it's
// reopened by reopening the year, not on its own.
export async function yearOfClosedPeriod(periodId: number): Promise<number | null> {
  const res = await query<{ year: number }>(`SELECT year FROM gl_year_closings WHERE closed_period_id = $1 AND reopened_at IS NULL`, [periodId]);
  return res.rows[0]?.year ?? null;
}
