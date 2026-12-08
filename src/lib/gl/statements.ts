import { query } from "@/lib/db";
import { getBaseCurrency } from "@/lib/settings";
import { goneMessage } from "@/lib/notFound";
import { GlError } from "@/lib/gl/errors";
import { isValidIsoDate } from "@/lib/gl/journal";
import {
  COST_CENTER_LABELS,
  buildBalanceSheet,
  buildGeneralLedger,
  buildProfitAndLoss,
  resetsEachYear,
  yearStart,
  type AccountTotals,
  type BalanceSheet,
  type ChartAccount,
  type CostCenter,
  type GeneralLedger,
  type LedgerLineInput,
  type ProfitAndLoss,
} from "@/lib/gl/statementsDisplay";

// The journal's statements (0.5.48, docs/erp-v6-roadmap.md "F4 build plan",
// slice 4): sums of gl_journal_lines' base amounts, handed to the pure
// builders in statementsDisplay.ts. Who may read them is the route's check
// (glReader: Admin-level). The trial balance is journal.ts's trialBalance().

// The most lines the general ledger lists at once; beyond that, a shorter
// range keeps the page and the PDF quick.
export const GL_LEDGER_MAX_LINES = 5000;

function checkDate(value: string, message = "Choose a valid date."): void {
  if (!isValidIsoDate(value)) throw new GlError(message);
}

function checkRange(from: string, to: string): void {
  checkDate(from, "Choose a valid start date.");
  checkDate(to, "Choose a valid end date.");
  if (from > to) throw new GlError("The start date must be on or before the end date.");
}

async function loadChart(): Promise<ChartAccount[]> {
  const res = await query<ChartAccount>(
    `SELECT id, code, name, account_type, parent_id, is_group FROM gl_accounts ORDER BY code`
  );
  return res.rows;
}

// Each account's base-currency debits and credits for entries dated from
// `from` (or the beginning) to `to`, optionally only lines tagged with one
// Department, Project or Team. 0.5.82: profit and loss leaves out the
// year-end close (and its reversal), so a closed year still shows its
// income and expenses; the balance sheet and trial balance keep it.
async function accountTotals(
  from: string | null,
  to: string,
  costCenter: CostCenter | null = null,
  withoutYearEnd = false
): Promise<AccountTotals[]> {
  const res = await query<AccountTotals>(
    `SELECT l.account_id, SUM(l.debit_base) AS debit, SUM(l.credit_base) AS credit
     FROM gl_journal_lines l
     JOIN gl_journal_entries e ON e.id = l.entry_id
     WHERE ($1::date IS NULL OR e.entry_date >= $1::date)
       AND e.entry_date <= $2::date
       AND ($3::text IS NULL
            OR ($3 = 'department' AND l.department_id = $4::int)
            OR ($3 = 'project' AND l.project_id = $4::int)
            OR ($3 = 'team' AND l.team_id = $4::int))
       AND NOT ($5::boolean AND (e.source_type = 'year_end'
            OR (e.source_type = 'reversal' AND EXISTS (
                  SELECT 1 FROM gl_journal_entries o WHERE o.id = e.reverses_entry_id AND o.source_type = 'year_end'))))
     GROUP BY l.account_id`,
    [from, to, costCenter?.kind ?? null, costCenter?.id ?? null, withoutYearEnd]
  );
  return res.rows;
}

// "Department: Sales". Tags are plain ids, so a deleted one reads "Team #4".
export async function costCenterLabel(cc: CostCenter): Promise<string> {
  const table = { department: "departments", project: "projects", team: "teams" }[cc.kind];
  const res = await query<{ name: string }>(`SELECT name FROM ${table} WHERE id = $1`, [cc.id]);
  return `${COST_CENTER_LABELS[cc.kind]}: ${res.rows[0]?.name ?? `#${cc.id}`}`;
}

export async function profitAndLoss(from: string, to: string, costCenter: CostCenter | null = null): Promise<ProfitAndLoss> {
  checkRange(from, to);
  const [chart, totals, baseCurrency, label] = await Promise.all([
    loadChart(),
    accountTotals(from, to, costCenter, true),
    getBaseCurrency(),
    costCenter ? costCenterLabel(costCenter) : Promise.resolve(null),
  ]);
  return buildProfitAndLoss({ chart, totals, from, to, baseCurrency, costCenter: label });
}

export async function balanceSheet(asOf: string): Promise<BalanceSheet> {
  checkDate(asOf);
  const [chart, totals, thisYear, baseCurrency] = await Promise.all([
    loadChart(),
    accountTotals(null, asOf),
    accountTotals(yearStart(asOf), asOf),
    getBaseCurrency(),
  ]);
  return buildBalanceSheet({ chart, totals, thisYear, asOf, baseCurrency });
}

export async function generalLedger(accountId: number, from: string, to: string): Promise<GeneralLedger> {
  checkRange(from, to);
  const found = await query<ChartAccount>(
    `SELECT id, code, name, account_type, parent_id, is_group FROM gl_accounts WHERE id = $1`,
    [accountId]
  );
  const account = found.rows[0];
  if (!account) throw new GlError(goneMessage("account"), 404);
  if (account.is_group) throw new GlError(`${account.code} ${account.name} is a group heading. Choose an account under it.`);

  // An income or expense account's opening balance counts from 1 January:
  // earlier years are in equity (the balance sheet's earnings rows).
  const openingFrom = resetsEachYear(account.account_type) ? yearStart(from) : null;
  const [opening, lines, baseCurrency] = await Promise.all([
    query<{ debit: string; credit: string }>(
      `SELECT COALESCE(SUM(l.debit_base), 0) AS debit, COALESCE(SUM(l.credit_base), 0) AS credit
       FROM gl_journal_lines l
       JOIN gl_journal_entries e ON e.id = l.entry_id
       WHERE l.account_id = $1 AND e.entry_date < $2::date AND ($3::date IS NULL OR e.entry_date >= $3::date)`,
      [accountId, from, openingFrom]
    ),
    query<LedgerLineInput>(
      `SELECT e.id AS entry_id, e.entry_date, e.description AS entry_description, l.description AS line_description,
              e.source_type, e.source_id, l.debit_base AS debit, l.credit_base AS credit
       FROM gl_journal_lines l
       JOIN gl_journal_entries e ON e.id = l.entry_id
       WHERE l.account_id = $1 AND e.entry_date >= $2::date AND e.entry_date <= $3::date
       ORDER BY e.entry_date, e.id, l.line_no
       LIMIT $4`,
      [accountId, from, to, GL_LEDGER_MAX_LINES + 1]
    ),
    getBaseCurrency(),
  ]);
  if (lines.rows.length > GL_LEDGER_MAX_LINES) {
    throw new GlError(
      `${account.code} ${account.name} has more than ${GL_LEDGER_MAX_LINES.toLocaleString("en-US")} lines in that range. Choose a shorter range.`
    );
  }
  return buildGeneralLedger({ account, from, to, baseCurrency, opening: opening.rows[0], lines: lines.rows });
}
