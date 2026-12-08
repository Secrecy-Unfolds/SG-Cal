import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { GlError } from "@/lib/gl/errors";
import type { FinancialAccountType } from "@/lib/accountingDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { insertAuditLog, logFieldDiffs } from "@/lib/auditLog";
import { historyStatus } from "@/lib/gl/history";

export type FinancialAccountRow = {
  id: number;
  name: string;
  account_type: FinancialAccountType;
  currency: string;
  // 0.5.45: its own ledger account under "Cash and bank" (1130-1189).
  gl_account_id: number | null;
  balance: string; // from the General Ledger, see ACCOUNT_SELECT below
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
};

// Balance (0.5.62): what the General Ledger holds in this account's own
// ledger account (debits less credits), in the account's currency, the same
// figure as the ledger's statements. Before, this added up the approved
// transactions that named the account (with VAT since 0.5.56), which left
// out everything else that moves money: invoice payments, payroll,
// recurring entries, capital, payouts, vendor payments (docs/erp-v6-roadmap.md,
// "most money never reaches a bank account"). Lines in another currency
// don't count, as before: an account holds one currency. Only what's in the
// journal counts: an approved record posts at once; history counts once
// it's converted (bankLedgerStatus below says when that's still to do).
const ACCOUNT_SELECT = `
  SELECT a.id, a.name, a.account_type, a.currency, a.gl_account_id,
         COALESCE((
           SELECT SUM(l.debit) - SUM(l.credit)
           FROM gl_journal_lines l
           WHERE l.account_id = a.gl_account_id AND l.currency = a.currency
         ), 0) AS balance,
         a.created_by, u.username AS created_by_username, a.created_at
  FROM financial_accounts a
  LEFT JOIN users u ON u.id = a.created_by
`;

// What the Accounts page says beside the balances (0.5.62):
// - unassigned: money the ledger holds in "Bank — main" (bank_default),
//   the bank side of every record that names no bank or cash account, per
//   currency;
// - historyToConvert: records from before automatic posting started that
//   aren't in the journal yet (General Ledger → Convert history);
// - waitingToPost: records that couldn't post yet (General Ledger →
//   Waiting to post).
export type BankLedgerStatus = {
  unassigned: { currency: string; balance: string }[];
  historyToConvert: number;
  waitingToPost: number;
};

export async function bankLedgerStatus(): Promise<BankLedgerStatus> {
  const [unassigned, history, waiting] = await Promise.all([
    query<{ currency: string; balance: string }>(
      `SELECT l.currency, SUM(l.debit) - SUM(l.credit) AS balance
       FROM gl_journal_lines l
       JOIN gl_accounts g ON g.id = l.account_id
       WHERE g.system_key = 'bank_default'
       GROUP BY l.currency
       HAVING SUM(l.debit) - SUM(l.credit) <> 0
       ORDER BY l.currency`
    ),
    historyStatus(),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM gl_outbox`),
  ]);
  return {
    unassigned: unassigned.rows,
    historyToConvert: Math.max(0, history.records - history.inJournal),
    waitingToPost: waiting.rows[0]?.n ?? 0,
  };
}

// A bank or cash account as a "Paid from / into" picker lists it (0.5.63):
// no balance, since the forms that use it aren't all Accounting's.
export type BankAccountOption = { id: number; name: string; account_type: FinancialAccountType; currency: string };

export async function listBankAccountOptions(): Promise<BankAccountOption[]> {
  const res = await query<BankAccountOption>(`SELECT id, name, account_type, currency FROM financial_accounts ORDER BY name`);
  return res.rows;
}

// Why money in `currency` can't be paid from / into this account, or null.
// null id = no account (it posts to "Bank — main"). An account holds one
// currency, and its balance only counts lines in that currency.
export async function bankAccountError(id: number | null, currency: string): Promise<string | null> {
  if (id === null) return null;
  const res = await query<{ currency: string }>(`SELECT currency FROM financial_accounts WHERE id = $1`, [id]);
  const account = res.rows[0];
  if (!account) return "That bank or cash account no longer exists. Choose again.";
  const wanted = currency.trim().toUpperCase();
  if (account.currency.toUpperCase() !== wanted) {
    return `That account holds ${account.currency}; choose one in ${wanted}.`;
  }
  return null;
}

// The account's currency, or null when it doesn't exist (0.5.65: a
// payroll run pays only the salaries in its account's currency from it).
export async function bankAccountCurrency(id: number): Promise<string | null> {
  const res = await query<{ currency: string }>(`SELECT currency FROM financial_accounts WHERE id = $1`, [id]);
  return res.rows[0]?.currency ?? null;
}

// A request body's financialAccountId: a positive whole number, or null.
export function parseBankAccountId(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

export async function listFinancialAccounts(): Promise<FinancialAccountRow[]> {
  const res = await query<FinancialAccountRow>(`${ACCOUNT_SELECT} ORDER BY a.name`);
  return res.rows;
}

// Paginated sibling — used only by the Accounts sub-tab's UI table (via its
// API route). The Ledger's own Add Transaction / Add Budget account dropdowns need the
// complete unpaginated list, so they keep calling listFinancialAccounts()
// above.
export async function listFinancialAccountsPage(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<FinancialAccountRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const selectWithCount = ACCOUNT_SELECT.replace(
    "FROM financial_accounts a",
    ", COUNT(*) OVER() AS total_count FROM financial_accounts a"
  );
  const res = await query<FinancialAccountRow & { total_count: string }>(
    `${selectWithCount} ORDER BY a.name LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getFinancialAccountById(id: number): Promise<FinancialAccountRow | null> {
  const res = await query<FinancialAccountRow>(`${ACCOUNT_SELECT} WHERE a.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// The ledger account a bank or cash account posts to (0.5.45), made with it
// in the same transaction: the next free code in 1130-1189, under the group
// Bank — main sits in ("Cash and bank").
async function createLedgerAccountFor(client: PoolClient, name: string): Promise<{ id: number; code: string }> {
  // Two accounts made at once would pick the same free code (0.5.47).
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('gl_next_bank_code'))`);
  const res = await client.query<{ id: number; code: string }>(
    `INSERT INTO gl_accounts (code, name, account_type, parent_id, is_group, description)
     SELECT gl_next_bank_code(), left($1, 120), 'asset', b.parent_id, false,
            'The ledger account of a bank or cash account in Accounting → Accounts.'
     FROM gl_accounts b WHERE b.system_key = 'bank_default' AND gl_next_bank_code() IS NOT NULL
     RETURNING id, code`,
    [name]
  );
  if (!res.rows[0]) throw new Error("NO_LEDGER_CODE");
  return res.rows[0];
}

export async function createFinancialAccount(input: {
  name: string;
  accountType: FinancialAccountType;
  currency: string;
  createdBy: number;
  createdByUsername: string;
}): Promise<FinancialAccountRow> {
  const ids = await withTransaction(async (client) => {
    const ledger = await createLedgerAccountFor(client, input.name);
    const res = await client.query<{ id: number }>(
      `INSERT INTO financial_accounts (name, account_type, currency, created_by, gl_account_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.name, input.accountType, input.currency, input.createdBy, ledger.id]
    );
    return { id: res.rows[0].id, ledger };
  });
  await insertAuditLog({
    entityType: "gl_account",
    entityId: ids.ledger.id,
    field: "created",
    oldValue: null,
    newValue: `${ids.ledger.code} ${input.name} (for the bank or cash account)`,
    actorId: input.createdBy,
    actorUsername: input.createdByUsername,
  });
  const created = await getFinancialAccountById(ids.id);
  if (!created) throw new Error("Failed to load created financial account");
  await insertAuditLog({
    entityType: "financial_account",
    entityId: created.id,
    field: "created",
    oldValue: null,
    newValue: `name=${created.name}; type=${created.account_type}; currency=${created.currency}`,
    actorId: input.createdBy,
    actorUsername: input.createdByUsername,
  });
  return created;
}

export async function updateFinancialAccount(
  id: number,
  input: { name: string; accountType: FinancialAccountType; currency: string },
  actor: { id: number; username: string }
): Promise<FinancialAccountRow | null> {
  const before = await getFinancialAccountById(id);
  await query(`UPDATE financial_accounts SET name = $1, account_type = $2, currency = $3 WHERE id = $4`, [
    input.name,
    input.accountType,
    input.currency,
    id,
  ]);
  // Its ledger account keeps its name (0.5.45).
  if (before?.gl_account_id && before.name !== input.name) {
    await query(`UPDATE gl_accounts SET name = left($1, 120), updated_at = now() WHERE id = $2`, [input.name, before.gl_account_id]);
  }
  if (before) {
    await logFieldDiffs(
      "financial_account",
      id,
      { name: before.name, account_type: before.account_type, currency: before.currency },
      { name: input.name, account_type: input.accountType, currency: input.currency },
      ["name", "account_type", "currency"],
      actor.id,
      actor.username
    );
  }
  return getFinancialAccountById(id);
}

// Transactions linked to this account keep their link cleared (ON DELETE
// SET NULL on accounting_transactions.financial_account_id) — deleting an
// account never deletes ledger history.
//
// 0.5.45: refused once its ledger account has postings (GlError) — the
// journal's history stays on it; an unused ledger account goes with it.
export async function deleteFinancialAccount(id: number, actor: { id: number; username: string }): Promise<void> {
  const existing = await getFinancialAccountById(id);
  if (existing?.gl_account_id) {
    const used = await query(`SELECT 1 FROM gl_journal_lines WHERE account_id = $1 LIMIT 1`, [existing.gl_account_id]);
    if (used.rows.length > 0) {
      throw new GlError("This account has postings in the General Ledger, so it can't be deleted.", 409);
    }
  }
  await withTransaction(async (client) => {
    await client.query(`DELETE FROM financial_accounts WHERE id = $1`, [id]);
    if (existing?.gl_account_id) {
      await client.query(
        `DELETE FROM gl_accounts WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM gl_journal_lines WHERE account_id = $1)`,
        [existing.gl_account_id]
      );
    }
  });
  if (existing) {
    await insertAuditLog({
      entityType: "financial_account",
      entityId: id,
      field: "deleted",
      oldValue: `name=${existing.name}; type=${existing.account_type}; currency=${existing.currency}`,
      newValue: null,
      actorId: actor.id,
      actorUsername: actor.username,
    });
  }
}
