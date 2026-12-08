import type { PoolClient, QueryResultRow } from "pg";
import { query, withTransaction } from "@/lib/db";
import { reconcileFigures, type Reconciliation } from "@/lib/bankStatementDisplay";
import { formatMoney } from "@/lib/procurementDisplay";
import { GlError } from "@/lib/gl/errors";
import { insertAuditLog } from "@/lib/auditLog";

// Reconciling a bank statement (0.5.80, A5 part 4): its closing balance
// against the books on its last day, the difference explained by what
// isn't matched (reconcileFigures). Marking it reconciled locks its
// matches; it needs every line on it matched to a live entry, nothing left
// unexplained, and the earlier statements reconciled first. Admin-level.

type Run = <T extends QueryResultRow>(sql: string, params: unknown[]) => Promise<{ rows: T[] }>;
const runner = (client: PoolClient | null): Run => (client ? (sql, params) => client.query(sql, params) : (sql, params) => query(sql, params));

export type ReconciliationView = {
  reconciliation: Reconciliation | null;
  currency: string;
  // The statement's own lines against its balances, and against the one
  // before it: a gap in either points at missing lines or a missing
  // statement.
  addsUp: { difference: number } | null;
  continuity: { previousClosing: number; difference: number } | null;
  unmatchedHere: number;
  // Why it can't be marked reconciled yet; empty when it can.
  blockers: string[];
};

type StatementHead = {
  id: number;
  financial_account_id: number;
  period_start: string;
  period_end: string;
  opening_balance: string | null;
  closing_balance: string | null;
  status: "open" | "reconciled";
  gl_account_id: number | null;
  currency: string;
};

const num = (v: string | null) => (v === null ? null : parseFloat(v));
const th = (n: number) => Math.round(n * 1000);

async function viewOf(run: Run, s: StatementHead): Promise<ReconciliationView> {
  const blockers: string[] = [];
  const first = (
    await run<{ period_start: string; opening_balance: string | null }>(
      `SELECT period_start::text, opening_balance FROM bank_statements WHERE financial_account_id = $1 ORDER BY period_start, id LIMIT 1`,
      [s.financial_account_id]
    )
  ).rows[0];
  const lines = await run<{ id: number; date: string; description: string; amount: string; matched: boolean; statement_id: number }>(
    `SELECT bl.id, bl.date::text, bl.description, bl.amount, bl.matched_line_id IS NOT NULL AS matched, bl.statement_id
     FROM bank_statement_lines bl JOIN bank_statements bs ON bs.id = bl.statement_id
     WHERE bs.financial_account_id = $1 AND (bl.date <= $2 OR bl.statement_id = $3)
     ORDER BY bl.date, bl.id`,
    [s.financial_account_id, s.period_end, s.id]
  );
  // Lines on this statement not matched to a live entry (none, or one that
  // was reversed since).
  const unmatchedHere = Number(
    (
      await run<{ n: string }>(
        `SELECT COUNT(*) AS n FROM bank_statement_lines bl
         LEFT JOIN gl_journal_lines l ON l.id = bl.matched_line_id
         LEFT JOIN gl_journal_entries e ON e.id = l.entry_id
         WHERE bl.statement_id = $1
           AND (l.id IS NULL OR e.reverses_entry_id IS NOT NULL
                OR EXISTS (SELECT 1 FROM gl_journal_entries r WHERE r.reverses_entry_id = e.id))`,
        [s.id]
      )
    ).rows[0].n
  );
  const earlier = await run<{ status: string; closing_balance: string | null }>(
    `SELECT status, closing_balance FROM bank_statements
     WHERE financial_account_id = $1 AND (period_end, id) < ($2::date, $3)
     ORDER BY period_end DESC, id DESC`,
    [s.financial_account_id, s.period_end, s.id]
  );

  const opening = num(s.opening_balance);
  const closing = num(s.closing_balance);
  const own = lines.rows.filter((l) => l.statement_id === s.id);
  const addsUp =
    opening === null || closing === null ? null : { difference: (th(closing) - th(opening) - own.reduce((t, l) => t + th(parseFloat(l.amount)), 0)) / 1000 };
  const prevClosing = earlier.rows[0] ? num(earlier.rows[0].closing_balance) : null;
  const continuity = prevClosing === null || opening === null ? null : { previousClosing: prevClosing, difference: (th(opening) - th(prevClosing)) / 1000 };

  let reconciliation: Reconciliation | null = null;
  if (!s.gl_account_id) {
    blockers.push("This bank account has no ledger account yet. Open Ledger → Accounts and convert history first.");
  } else {
    const books = await run<{ id: number; entry_id: number; date: string; description: string; amount: string; matched_on: string | null }>(
      `SELECT l.id, e.id AS entry_id, e.entry_date::text AS date, e.description, (l.debit - l.credit)::text AS amount,
              (SELECT bl.date::text FROM bank_statement_lines bl WHERE bl.matched_line_id = l.id) AS matched_on
       FROM gl_journal_lines l JOIN gl_journal_entries e ON e.id = l.entry_id
       WHERE l.account_id = $1 AND l.currency = $2
         AND (e.entry_date <= $3
              OR EXISTS (SELECT 1 FROM bank_statement_lines bl WHERE bl.matched_line_id = l.id AND bl.date <= $3))
       ORDER BY e.entry_date, l.id`,
      [s.gl_account_id, s.currency, s.period_end]
    );
    reconciliation = reconcileFigures({
      periodEnd: s.period_end,
      closingBalance: closing,
      firstStart: first.period_start,
      firstOpening: num(first.opening_balance),
      books: books.rows.map((b) => ({
        id: b.id,
        entryId: b.entry_id,
        date: b.date,
        description: b.description,
        amount: parseFloat(b.amount),
        matchedOn: b.matched_on,
      })),
      statementLines: lines.rows
        .filter((l) => l.date <= s.period_end)
        .map((l) => ({ id: l.id, date: l.date, description: l.description, amount: parseFloat(l.amount), matched: l.matched })),
    });
  }

  if (closing === null) blockers.push("Enter the statement's closing balance.");
  if (first.opening_balance === null) blockers.push(`Enter the opening balance of the first statement (from ${first.period_start}).`);
  if (unmatchedHere > 0) blockers.push(`${unmatchedHere} line${unmatchedHere === 1 ? "" : "s"} on this statement ${unmatchedHere === 1 ? "isn't" : "aren't"} matched to an entry in the books.`);
  if (earlier.rows.some((r) => r.status === "open")) blockers.push("Reconcile the earlier statements for this account first.");
  if (reconciliation?.unexplained != null && reconciliation.unexplained !== 0) {
    blockers.push(`The balances don't agree yet: ${formatMoney(reconciliation.unexplained, s.currency)} is unexplained.`);
  }
  return { reconciliation, currency: s.currency, addsUp, continuity, unmatchedHere, blockers };
}

const HEAD_SQL = `
  SELECT s.id, s.financial_account_id, s.period_start::text, s.period_end::text, s.opening_balance, s.closing_balance,
         s.status, fa.gl_account_id, fa.currency
  FROM bank_statements s JOIN financial_accounts fa ON fa.id = s.financial_account_id
  WHERE s.id = $1`;

export async function reconciliationView(statementId: number): Promise<ReconciliationView | null> {
  const run = runner(null);
  const s = (await run<StatementHead>(HEAD_SQL, [statementId])).rows[0];
  return s ? viewOf(run, s) : null;
}

const periodText = (s: StatementHead) => `statement #${s.id} (${s.period_start} to ${s.period_end})`;

// Marks a statement reconciled, checking again under its lock.
export async function reconcileStatement(statementId: number, actor: { id: number; username: string }): Promise<void> {
  const s = await withTransaction(async (client) => {
    const run = runner(client);
    const head = (await run<StatementHead>(`${HEAD_SQL} FOR UPDATE OF s`, [statementId])).rows[0];
    if (!head) throw new GlError("That statement no longer exists", 404);
    if (head.status !== "open") throw new GlError("This statement is already reconciled", 409);
    const view = await viewOf(run, head);
    if (view.blockers.length > 0) throw new GlError(view.blockers.join(" "), 409);
    await client.query(`UPDATE bank_statements SET status = 'reconciled', reconciled_by = $1, reconciled_at = now() WHERE id = $2`, [actor.id, statementId]);
    return head;
  });
  await insertAuditLog({
    entityType: "financial_account",
    entityId: s.financial_account_id,
    field: "bank_statement_status",
    oldValue: `open: ${periodText(s)}`,
    newValue: `reconciled: ${periodText(s)}`,
    actorId: actor.id,
    actorUsername: actor.username,
  });
}

// Reopens the latest reconciled statement of an account (to correct it);
// a later reconciled statement has to be reopened first.
export async function reopenStatement(statementId: number, actor: { id: number; username: string }): Promise<void> {
  const s = await withTransaction(async (client) => {
    const run = runner(client);
    const head = (await run<StatementHead>(`${HEAD_SQL} FOR UPDATE OF s`, [statementId])).rows[0];
    if (!head) throw new GlError("That statement no longer exists", 404);
    if (head.status !== "reconciled") throw new GlError("This statement isn't reconciled", 409);
    const later = await run<{ id: number }>(
      `SELECT id FROM bank_statements WHERE financial_account_id = $1 AND status = 'reconciled' AND (period_end, id) > ($2::date, $3) LIMIT 1`,
      [head.financial_account_id, head.period_end, head.id]
    );
    if (later.rows.length > 0) throw new GlError("A later statement for this account is reconciled. Reopen that one first.", 409);
    await client.query(`UPDATE bank_statements SET status = 'open', reconciled_by = NULL, reconciled_at = NULL WHERE id = $1`, [statementId]);
    return head;
  });
  await insertAuditLog({
    entityType: "financial_account",
    entityId: s.financial_account_id,
    field: "bank_statement_status",
    oldValue: `reconciled: ${periodText(s)}`,
    newValue: `open: ${periodText(s)}`,
    actorId: actor.id,
    actorUsername: actor.username,
  });
}

// The opening and closing balances of an open statement, as the bank
// printed them (a file without a balance column, or a correction). A value
// left undefined is kept.
export async function setStatementBalances(
  statementId: number,
  input: { openingBalance?: number | null; closingBalance?: number | null },
  actor: { id: number; username: string }
): Promise<void> {
  const { head, before } = await withTransaction(async (client) => {
    const run = runner(client);
    const head = (await run<StatementHead>(`${HEAD_SQL} FOR UPDATE OF s`, [statementId])).rows[0];
    if (!head) throw new GlError("That statement no longer exists", 404);
    if (head.status !== "open") throw new GlError("This statement is reconciled. Reopen it to change its balances.", 409);
    const opening = input.openingBalance === undefined ? head.opening_balance : input.openingBalance;
    const closing = input.closingBalance === undefined ? head.closing_balance : input.closingBalance;
    await client.query(`UPDATE bank_statements SET opening_balance = $1, closing_balance = $2 WHERE id = $3`, [opening, closing, statementId]);
    return { head, before: { opening: head.opening_balance, closing: head.closing_balance } };
  });
  for (const [field, key, old] of [
    ["bank_statement_opening_balance", "openingBalance", before.opening],
    ["bank_statement_closing_balance", "closingBalance", before.closing],
  ] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if ((old === null ? null : th(parseFloat(old))) === (value === null ? null : th(value))) continue;
    await insertAuditLog({
      entityType: "financial_account",
      entityId: head.financial_account_id,
      field,
      oldValue: old === null ? null : `${old} (${periodText(head)})`,
      newValue: value === null ? null : `${value} (${periodText(head)})`,
      actorId: actor.id,
      actorUsername: actor.username,
    });
  }
}

// An entry matched on a reconciled statement can't be reversed: that would
// change a reconciled balance. The statement has to be reopened first.
export async function reconciledStatementOfEntry(entryId: number): Promise<{ id: number; period_start: string; period_end: string } | null> {
  const res = await query<{ id: number; period_start: string; period_end: string }>(
    `SELECT bs.id, bs.period_start::text, bs.period_end::text
     FROM gl_journal_lines l
     JOIN bank_statement_lines bl ON bl.matched_line_id = l.id
     JOIN bank_statements bs ON bs.id = bl.statement_id
     WHERE l.entry_id = $1 AND bs.status = 'reconciled'
     LIMIT 1`,
    [entryId]
  );
  return res.rows[0] ?? null;
}
