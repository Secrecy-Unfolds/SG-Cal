import { query, withTransaction } from "@/lib/db";
import { rankCandidates, suggestMatch, type BookLine } from "@/lib/bankStatementDisplay";
import { getStatement, type BankStatementLineRow, type BankStatementRow } from "@/lib/bankStatements";
import { thousandths } from "@/lib/moneyPrecision";
import { postJournalEntry } from "@/lib/gl/journal";
import { GlError } from "@/lib/gl/errors";

// Matching statement lines to the books (0.5.78, A5 part 2). The books are
// the journal lines on the bank or cash account's own ledger account, in its
// currency; an entry that's been reversed, and the reversal itself, are left
// out (together they're nothing). Money in is a debit there, so a book
// line's amount is debit − credit, signed like the statement.

const BOOK_LINES_SQL = `
  SELECT l.id AS journal_line_id, e.id AS entry_id, e.entry_date::text AS date,
         e.description || CASE WHEN l.description <> '' THEN ' — ' || l.description ELSE '' END AS description,
         (l.debit - l.credit)::text AS amount,
         (SELECT bl.id FROM bank_statement_lines bl WHERE bl.matched_line_id = l.id) AS statement_line_id
  FROM gl_journal_lines l
  JOIN gl_journal_entries e ON e.id = l.entry_id
  JOIN financial_accounts fa ON fa.gl_account_id = l.account_id AND fa.currency = l.currency
  WHERE fa.id = $1
    AND e.reverses_entry_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM gl_journal_entries r WHERE r.reverses_entry_id = e.id)`;

type BookRow = { journal_line_id: number; entry_id: number; date: string; description: string; amount: string; statement_line_id: number | null };

const toBook = (r: BookRow): BookLine & { statementLineId: number | null } => ({
  journalLineId: r.journal_line_id,
  entryId: r.entry_id,
  date: r.date,
  description: r.description,
  amount: parseFloat(r.amount),
  statementLineId: r.statement_line_id,
});

// The account's book lines dated from `from` to `to` (inclusive).
export async function bookLines(financialAccountId: number, from: string, to: string) {
  const res = await query<BookRow>(`${BOOK_LINES_SQL} AND e.entry_date BETWEEN $2 AND $3 ORDER BY e.entry_date, l.id`, [financialAccountId, from, to]);
  return res.rows.map(toBook);
}

const shiftDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type MatchedBook = BookLine & { statementLineId: number | null };
export type StatementLineView = BankStatementLineRow & {
  match: MatchedBook | null;
  suggestion: (BookLine & { days: number; common: number }) | null;
  candidates: (BookLine & { days: number; common: number })[];
};

// A statement with each line's match, or its suggestion and other
// candidates (the same amount within 30 days, not matched elsewhere).
export async function statementView(id: number): Promise<{ statement: BankStatementRow; lines: StatementLineView[] } | null> {
  const found = await getStatement(id);
  if (!found) return null;
  const { statement, lines } = found;
  const books = await bookLines(statement.financial_account_id, shiftDays(statement.period_start, -30), shiftDays(statement.period_end, 30));
  const byId = new Map(books.map((b) => [b.journalLineId, b]));
  const free = books.filter((b) => b.statementLineId === null);
  return {
    statement,
    lines: lines.map((l) => {
      if (l.matched_line_id !== null) {
        return { ...l, match: byId.get(l.matched_line_id) ?? null, suggestion: null, candidates: [] };
      }
      const shape = { date: l.date, amount: parseFloat(l.amount), description: l.description, reference: l.reference };
      return {
        ...l,
        match: null,
        suggestion: statement.status === "open" ? suggestMatch(shape, free) : null,
        candidates: statement.status === "open" ? rankCandidates(shape, free).slice(0, 5) : [],
      };
    }),
  };
}

export type MatchOutcome = "OK" | "GONE" | "LOCKED" | "NOT_ON_STATEMENT" | "ALREADY_MATCHED" | "NOT_A_BOOK_LINE" | "AMOUNT_DIFFERS" | "TAKEN";

// Matches a statement line to a book line. One transaction holding the
// statement's row lock, so two people can't match at once against a
// statement being reconciled.
export async function matchLine(statementId: number, lineId: number, journalLineId: number, actorId: number): Promise<MatchOutcome> {
  return withTransaction(async (client) => {
    const s = await client.query<{ status: string; financial_account_id: number }>(
      `SELECT status, financial_account_id FROM bank_statements WHERE id = $1 FOR UPDATE`,
      [statementId]
    );
    if (!s.rows[0]) return "GONE";
    if (s.rows[0].status !== "open") return "LOCKED";
    const line = await client.query<{ amount: string; matched_line_id: number | null }>(
      `SELECT amount, matched_line_id FROM bank_statement_lines WHERE id = $1 AND statement_id = $2`,
      [lineId, statementId]
    );
    if (!line.rows[0]) return "NOT_ON_STATEMENT";
    if (line.rows[0].matched_line_id !== null) return "ALREADY_MATCHED";
    const book = await client.query<BookRow>(`${BOOK_LINES_SQL} AND l.id = $2`, [s.rows[0].financial_account_id, journalLineId]);
    if (!book.rows[0]) return "NOT_A_BOOK_LINE";
    if (thousandths(book.rows[0].amount) !== thousandths(line.rows[0].amount)) return "AMOUNT_DIFFERS";
    if (book.rows[0].statement_line_id !== null) return "TAKEN";
    await client.query(`UPDATE bank_statement_lines SET matched_line_id = $1, matched_by = $2, matched_at = now() WHERE id = $3`, [
      journalLineId,
      actorId,
      lineId,
    ]);
    return "OK";
  });
}

export async function unmatchLine(statementId: number, lineId: number): Promise<"OK" | "GONE" | "LOCKED" | "NOT_ON_STATEMENT"> {
  return withTransaction(async (client) => {
    const s = await client.query<{ status: string }>(`SELECT status FROM bank_statements WHERE id = $1 FOR UPDATE`, [statementId]);
    if (!s.rows[0]) return "GONE";
    if (s.rows[0].status !== "open") return "LOCKED";
    const res = await client.query(
      `UPDATE bank_statement_lines SET matched_line_id = NULL, matched_by = NULL, matched_at = NULL WHERE id = $1 AND statement_id = $2`,
      [lineId, statementId]
    );
    return res.rowCount ? "OK" : "NOT_ON_STATEMENT";
  });
}

export const MATCH_MESSAGES: Record<Exclude<MatchOutcome, "OK">, [number, string]> = {
  GONE: [404, "That statement no longer exists"],
  LOCKED: [409, "This statement is reconciled; its matches are locked"],
  NOT_ON_STATEMENT: [404, "That line isn't on this statement"],
  ALREADY_MATCHED: [409, "That line is already matched. Unmatch it first."],
  NOT_A_BOOK_LINE: [400, "That isn't an entry on this bank account in the books (or it was reversed)"],
  AMOUNT_DIFFERS: [400, "The amounts differ, so they can't be the same movement"],
  TAKEN: [409, "That entry is already matched to another statement line"],
};

// ---- Entries from unmatched lines (0.5.79, A5 part 3) ----

// Posts the journal entry for a statement line with nothing in the books (a
// bank charge, interest, a transfer) and matches the line to it, in one
// transaction: dated as on the statement, in the account's currency, the
// bank's ledger account on one side and the chosen account on the other
// (money in debits the bank; money out credits it). A manual entry, so it
// can be reversed like any other. Refusals are GlErrors.
export async function createEntryFromLine(
  statementId: number,
  lineId: number,
  input: { accountId: number; description: string },
  actor: { id: number; username: string }
): Promise<number> {
  return withTransaction(async (client) => {
    const s = await client.query<{ status: string; gl_account_id: number | null; currency: string }>(
      `SELECT s.status, fa.gl_account_id, fa.currency
       FROM bank_statements s JOIN financial_accounts fa ON fa.id = s.financial_account_id
       WHERE s.id = $1 FOR UPDATE OF s`,
      [statementId]
    );
    if (!s.rows[0]) throw new GlError("That statement no longer exists", 404);
    const { status, gl_account_id: bankGl, currency } = s.rows[0];
    if (status !== "open") throw new GlError("This statement is reconciled; its matches are locked", 409);
    if (!bankGl) throw new GlError("This bank account has no ledger account yet. Open Ledger → Accounts and convert history first.", 409);
    if (input.accountId === bankGl) throw new GlError("Choose the other side of the entry, not the bank account itself.");
    const line = await client.query<{ date: string; amount: string; description: string; reference: string; matched_line_id: number | null }>(
      `SELECT date::text, amount, description, reference, matched_line_id FROM bank_statement_lines WHERE id = $1 AND statement_id = $2`,
      [lineId, statementId]
    );
    if (!line.rows[0]) throw new GlError("That line isn't on this statement", 404);
    if (line.rows[0].matched_line_id !== null) throw new GlError("That line is already matched. Unmatch it first.", 409);
    const th = thousandths(line.rows[0].amount);
    const amount = Math.abs(th) / 1000;
    const memo = line.rows[0].reference ? `Bank ref ${line.rows[0].reference}` : "";
    const bankSide = th > 0 ? { debit: amount, credit: 0 } : { debit: 0, credit: amount };
    const otherSide = th > 0 ? { debit: 0, credit: amount } : { debit: amount, credit: 0 };
    const entryId = await postJournalEntry(
      {
        date: line.rows[0].date,
        description: input.description.trim() || line.rows[0].description || "Bank statement line",
        currency,
        lines: [
          { accountId: bankGl, description: memo, ...bankSide },
          { accountId: input.accountId, description: memo, ...otherSide },
        ],
        actor,
      },
      client
    );
    const bankLine = await client.query<{ id: number }>(`SELECT id FROM gl_journal_lines WHERE entry_id = $1 AND account_id = $2`, [entryId, bankGl]);
    await client.query(`UPDATE bank_statement_lines SET matched_line_id = $1, matched_by = $2, matched_at = now() WHERE id = $3`, [
      bankLine.rows[0].id,
      actor.id,
      lineId,
    ]);
    return entryId;
  });
}

// The bank's balance from before the first statement, posted as the
// account's opening balance (0.5.98). The reconciliation counts a
// difference before the first statement as explained, since part of it can
// be cheques or deposits from before then that clear on a later statement;
// but where it's history missing from the books (as at go-live), the books'
// bank balance stays wrong by that much. This posts it: dated the day
// before the account's first statement, against the account chosen
// (usually Retained earnings). `amount` is signed: more on the bank than in
// the books is positive. A mistake is undone by reversing the entry.
export async function postOpeningBalance(
  statementId: number,
  input: { amount: number; accountId: number; description: string },
  actor: { id: number; username: string }
): Promise<number> {
  return withTransaction(async (client) => {
    const s = await client.query<{ status: string; gl_account_id: number | null; currency: string; financial_account_id: number }>(
      `SELECT s.status, fa.gl_account_id, fa.currency, s.financial_account_id
       FROM bank_statements s JOIN financial_accounts fa ON fa.id = s.financial_account_id
       WHERE s.id = $1 FOR UPDATE OF s`,
      [statementId]
    );
    if (!s.rows[0]) throw new GlError("That statement no longer exists", 404);
    const { status, gl_account_id: bankGl, currency, financial_account_id: accountId } = s.rows[0];
    if (status !== "open") throw new GlError("This statement is reconciled. Reopen it first.", 409);
    if (!bankGl) throw new GlError("This bank account has no ledger account yet. Open Ledger → Accounts and convert history first.", 409);
    if (input.accountId === bankGl) throw new GlError("Choose the other side of the entry, not the bank account itself.");
    const th = Math.round(input.amount * 1000);
    if (!Number.isFinite(th) || th === 0) throw new GlError("Enter the opening amount (not zero).");
    const first = await client.query<{ day_before: string }>(
      `SELECT (MIN(period_start) - 1)::text AS day_before FROM bank_statements WHERE financial_account_id = $1`,
      [accountId]
    );
    const amount = Math.abs(th) / 1000;
    const bankSide = th > 0 ? { debit: amount, credit: 0 } : { debit: 0, credit: amount };
    const otherSide = th > 0 ? { debit: 0, credit: amount } : { debit: amount, credit: 0 };
    return postJournalEntry(
      {
        date: first.rows[0].day_before,
        description: input.description.trim() || "Opening balance",
        currency,
        lines: [
          { accountId: bankGl, description: "", ...bankSide },
          { accountId: input.accountId, description: "", ...otherSide },
        ],
        actor,
      },
      client
    );
  });
}
