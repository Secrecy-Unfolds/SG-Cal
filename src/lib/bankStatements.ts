import { query, withTransaction } from "@/lib/db";
import {
  DATE_FORMATS,
  lineKey,
  splitAgainstImported,
  summarizeStatement,
  type BankCsvMapping,
  type StatementLine,
} from "@/lib/bankStatementDisplay";

// Bank statements (0.5.77, A5 part 1): the remembered CSV mapping per bank
// or cash account, and imported statements with their lines. Matching (part
// 2), entries from unmatched lines (part 3) and reconciling (part 4) build
// on these.

export type BankStatementRow = {
  id: number;
  financial_account_id: number;
  file_name: string;
  period_start: string;
  period_end: string;
  opening_balance: string | null;
  closing_balance: string | null;
  status: "open" | "reconciled";
  imported_by_username: string;
  imported_at: Date;
  reconciled_at: Date | null;
  lines: number;
  matched: number;
  money_in: string;
  money_out: string;
};

export type BankStatementLineRow = {
  id: number;
  line_no: number;
  date: string;
  description: string;
  reference: string;
  amount: string;
  balance: string | null;
  matched_line_id: number | null;
};

// A saved mapping, checked: anything malformed is treated as none.
export function asMapping(value: unknown): BankCsvMapping | null {
  const m = value as Partial<BankCsvMapping> | null;
  if (!m || typeof m !== "object") return null;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  if (!str(m.date) || !str(m.description) || !DATE_FORMATS.includes(m.dateFormat as never)) return null;
  if (m.amountMode !== "single" && m.amountMode !== "split") return null;
  const headerRow = Number(m.headerRow);
  return {
    headerRow: Number.isInteger(headerRow) && headerRow >= 1 && headerRow <= 50 ? headerRow : 1,
    date: m.date as string,
    dateFormat: m.dateFormat as BankCsvMapping["dateFormat"],
    description: m.description as string,
    reference: str(m.reference),
    amountMode: m.amountMode,
    amount: str(m.amount),
    moneyIn: str(m.moneyIn),
    moneyOut: str(m.moneyOut),
    balance: str(m.balance),
  };
}

export async function getMapping(financialAccountId: number): Promise<BankCsvMapping | null> {
  const res = await query<{ mapping: unknown }>(`SELECT mapping FROM bank_statement_mappings WHERE financial_account_id = $1`, [financialAccountId]);
  return res.rows[0] ? asMapping(res.rows[0].mapping) : null;
}

const STATEMENT_SELECT = `
  SELECT s.id, s.financial_account_id, s.file_name, s.period_start::text, s.period_end::text,
         s.opening_balance, s.closing_balance, s.status, s.imported_by_username, s.imported_at, s.reconciled_at,
         (SELECT COUNT(*) FROM bank_statement_lines l WHERE l.statement_id = s.id)::int AS lines,
         (SELECT COUNT(*) FROM bank_statement_lines l WHERE l.statement_id = s.id AND l.matched_line_id IS NOT NULL)::int AS matched,
         COALESCE((SELECT SUM(l.amount) FROM bank_statement_lines l WHERE l.statement_id = s.id AND l.amount > 0), 0) AS money_in,
         COALESCE((SELECT -SUM(l.amount) FROM bank_statement_lines l WHERE l.statement_id = s.id AND l.amount < 0), 0) AS money_out
  FROM bank_statements s`;

export async function listStatements(financialAccountId: number): Promise<BankStatementRow[]> {
  const res = await query<BankStatementRow>(`${STATEMENT_SELECT} WHERE s.financial_account_id = $1 ORDER BY s.period_end DESC, s.id DESC`, [
    financialAccountId,
  ]);
  return res.rows;
}

export async function getStatement(id: number): Promise<{ statement: BankStatementRow; lines: BankStatementLineRow[] } | null> {
  const s = await query<BankStatementRow>(`${STATEMENT_SELECT} WHERE s.id = $1`, [id]);
  if (!s.rows[0]) return null;
  const lines = await query<BankStatementLineRow>(
    `SELECT id, line_no, date::text, description, reference, amount, balance, matched_line_id
     FROM bank_statement_lines WHERE statement_id = $1 ORDER BY date, line_no`,
    [id]
  );
  return { statement: s.rows[0], lines: lines.rows };
}

// How many of each lineKey() are already imported for this account, so a
// statement that overlaps an earlier one only adds what's new (0.5.79:
// counted, so real repeats in one file aren't dropped).
async function importedKeyCounts(financialAccountId: number, from: string, to: string): Promise<Map<string, number>> {
  const res = await query<{ date: string; amount: string; description: string }>(
    `SELECT l.date::text, l.amount, l.description
     FROM bank_statement_lines l JOIN bank_statements s ON s.id = l.statement_id
     WHERE s.financial_account_id = $1 AND l.date BETWEEN $2 AND $3`,
    [financialAccountId, from, to]
  );
  const counts = new Map<string, number>();
  for (const r of res.rows) {
    const key = lineKey({ date: r.date, amount: parseFloat(r.amount), description: r.description });
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

// Splits a file's lines into new ones and ones already imported from an
// earlier statement (splitAgainstImported).
export async function splitDuplicates(
  financialAccountId: number,
  lines: StatementLine[]
): Promise<{ fresh: StatementLine[]; duplicates: StatementLine[] }> {
  const summary = summarizeStatement(lines);
  if (!summary.periodStart || !summary.periodEnd) return { fresh: [], duplicates: [] };
  return splitAgainstImported(lines, await importedKeyCounts(financialAccountId, summary.periodStart, summary.periodEnd));
}

// Saves the mapping and the statement with its new lines, in one
// transaction. The balances are the file's (or typed in when it has no
// balance column); null when unknown.
export async function importStatement(input: {
  financialAccountId: number;
  fileName: string;
  mapping: BankCsvMapping;
  lines: StatementLine[];
  openingBalance: number | null;
  closingBalance: number | null;
  actor: { id: number; username: string };
}): Promise<{ statementId: number | null; imported: number; duplicates: number }> {
  const { fresh, duplicates } = await splitDuplicates(input.financialAccountId, input.lines);
  const summary = summarizeStatement(input.lines);
  // 0.5.80: with lines left out as already imported, the statement starts at
  // its first new line, and its opening balance is the closing one less its
  // new lines, so its own lines add up (part 4 checks that).
  const periodStart = duplicates.length > 0 ? (summarizeStatement(fresh).periodStart ?? summary.periodStart) : summary.periodStart;
  const openingBalance =
    duplicates.length > 0 && input.closingBalance !== null
      ? (Math.round(input.closingBalance * 1000) - fresh.reduce((t, l) => t + Math.round(l.amount * 1000), 0)) / 1000
      : input.openingBalance;
  const statementId = await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO bank_statement_mappings (financial_account_id, mapping, updated_by, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (financial_account_id) DO UPDATE SET mapping = EXCLUDED.mapping, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.financialAccountId, JSON.stringify(input.mapping), input.actor.id]
    );
    if (fresh.length === 0 || !periodStart || !summary.periodEnd) return null;
    const s = await client.query<{ id: number }>(
      `INSERT INTO bank_statements (financial_account_id, file_name, period_start, period_end, opening_balance, closing_balance, imported_by, imported_by_username)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [
        input.financialAccountId,
        input.fileName.slice(0, 200),
        periodStart,
        summary.periodEnd,
        openingBalance,
        input.closingBalance,
        input.actor.id,
        input.actor.username,
      ]
    );
    const id = s.rows[0].id;
    await client.query(
      `INSERT INTO bank_statement_lines (statement_id, line_no, date, description, reference, amount, balance)
       SELECT $1, x.line_no, x.date, x.description, x.reference, x.amount, x.balance
       FROM unnest($2::int[], $3::date[], $4::text[], $5::text[], $6::numeric[], $7::numeric[])
         AS x(line_no, date, description, reference, amount, balance)`,
      [
        id,
        fresh.map((l) => l.lineNo),
        fresh.map((l) => l.date),
        fresh.map((l) => l.description.slice(0, 500)),
        fresh.map((l) => l.reference.slice(0, 200)),
        fresh.map((l) => l.amount),
        fresh.map((l) => l.balance),
      ]
    );
    return id;
  });
  return { statementId, imported: statementId === null ? 0 : fresh.length, duplicates: duplicates.length };
}

// An open statement can be removed (and imported again); a reconciled one
// can't (part 4).
export async function deleteStatement(id: number): Promise<"OK" | "GONE" | "RECONCILED"> {
  const res = await query(`DELETE FROM bank_statements WHERE id = $1 AND status = 'open'`, [id]);
  if (res.rowCount) return "OK";
  const cur = await query(`SELECT 1 FROM bank_statements WHERE id = $1`, [id]);
  return cur.rows.length ? "RECONCILED" : "GONE";
}
