import { query } from "@/lib/db";
import { insertAuditLog, logFieldDiffs } from "@/lib/auditLog";
import { goneMessage } from "@/lib/notFound";
import { GlError } from "@/lib/gl/errors";
import type { GlAccountRow, GlAccountType } from "@/lib/gl/glDisplay";

// The chart of accounts (0.5.43). Read by Admin-level; changed by the Super
// Admin only, until F1 brings the accountant role (the user's choice,
// 2026-11-28). The routes check who; this file checks what.

const ACCOUNT_SELECT = `
  SELECT a.id, a.code, a.name, a.account_type, a.parent_id, a.is_group, a.system_key,
         a.is_active, a.description,
         EXISTS (SELECT 1 FROM gl_journal_lines l WHERE l.account_id = a.id) AS has_postings
  FROM gl_accounts a
`;

export async function listGlAccounts(): Promise<GlAccountRow[]> {
  const res = await query<GlAccountRow>(`${ACCOUNT_SELECT} ORDER BY a.code`);
  return res.rows;
}

export async function getGlAccount(id: number): Promise<GlAccountRow | null> {
  const res = await query<GlAccountRow>(`${ACCOUNT_SELECT} WHERE a.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// The bank or cash account (Accounting → Accounts) this ledger account
// belongs to, by name, if any (0.5.45).
async function linkedFinancialAccount(glAccountId: number): Promise<string | null> {
  const res = await query<{ name: string }>(`SELECT name FROM financial_accounts WHERE gl_account_id = $1`, [glAccountId]);
  return res.rows[0]?.name ?? null;
}

// How many old categories post to this account (gl_category_map, 0.5.47).
async function mappedCategoryCount(glAccountId: number): Promise<number> {
  const res = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM gl_category_map WHERE gl_account_id = $1`, [glAccountId]);
  return res.rows[0]?.n ?? 0;
}

function mappedMessage(n: number, then: string): string {
  return `${n} ${n === 1 ? "category posts" : "categories post"} to this account (General Ledger → Convert history). Choose another account for ${n === 1 ? "it" : "them"} first, ${then}.`;
}

// The ledger account chosen on a transaction or recurring form (0.5.45):
// an active, postable account of the matching type (income for income, an
// expense account for an expense). The account id, or why it can't be used.
export async function checkPostingAccountChoice(
  value: unknown,
  type: "income" | "expense"
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const id = typeof value === "number" ? value : NaN;
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Choose a ledger account." };
  const account = await getGlAccount(id);
  if (!account) return { ok: false, error: "That ledger account no longer exists. Choose another." };
  if (account.is_group) return { ok: false, error: `${account.code} ${account.name} is a group heading. Choose an account under it.` };
  if (!account.is_active) return { ok: false, error: `${account.code} ${account.name} is inactive. Choose another.` };
  if (account.account_type !== type) {
    return { ok: false, error: type === "income" ? "Choose an income account for income." : "Choose an expense account for an expense." };
  }
  return { ok: true, id };
}

const CODE_PATTERN = /^\d{4}$/;

function cleanName(name: unknown): string {
  const value = typeof name === "string" ? name.trim() : "";
  if (!value) throw new GlError("An account needs a name.");
  if (value.length > 120) throw new GlError("An account name can be at most 120 characters.");
  return value;
}

function cleanDescription(description: unknown): string {
  const value = typeof description === "string" ? description.trim() : "";
  if (value.length > 500) throw new GlError("A description can be at most 500 characters.");
  return value;
}

// A new postable account under a group. Its type is the group's: an account
// under "Liabilities" is a liability.
export async function createGlAccount(input: {
  code: unknown;
  name: unknown;
  parentId: unknown;
  description?: unknown;
  actor: { id: number; username: string };
}): Promise<GlAccountRow> {
  const code = typeof input.code === "string" ? input.code.trim() : "";
  if (!CODE_PATTERN.test(code)) throw new GlError("An account code is four digits, e.g. 6510.");
  const name = cleanName(input.name);
  const description = cleanDescription(input.description);
  const parentId = Number(input.parentId);
  if (!Number.isInteger(parentId) || parentId <= 0) throw new GlError("Choose the group the account goes under.");

  const parent = await getGlAccount(parentId);
  if (!parent || !parent.is_group) throw new GlError("Choose the group the account goes under.");

  let id: number;
  try {
    const res = await query<{ id: number }>(
      `INSERT INTO gl_accounts (code, name, account_type, parent_id, is_group, description)
       VALUES ($1, $2, $3, $4, false, $5) RETURNING id`,
      [code, name, parent.account_type satisfies GlAccountType, parent.id, description]
    );
    id = res.rows[0].id;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new GlError(`Account code ${code} is already in use.`, 409);
    throw err;
  }
  await insertAuditLog({
    entityType: "gl_account",
    entityId: id,
    field: "created",
    oldValue: null,
    newValue: `${code} ${name}`,
    actorId: input.actor.id,
    actorUsername: input.actor.username,
  });
  return (await getGlAccount(id))!;
}

// Renames, re-describes, or makes an account (in)active. The code, type
// and group stay as they are: postings already made against it rely on
// them. An account automatic postings use (system_key) stays active.
export async function updateGlAccount(
  id: number,
  input: { name?: unknown; description?: unknown; isActive?: unknown; actor: { id: number; username: string } }
): Promise<GlAccountRow> {
  const before = await getGlAccount(id);
  if (!before) throw new GlError(goneMessage("account"), 404);

  const name = input.name === undefined ? before.name : cleanName(input.name);
  const description = input.description === undefined ? before.description : cleanDescription(input.description);
  const isActive = input.isActive === undefined ? before.is_active : input.isActive === true;
  if (!isActive && before.system_key) {
    throw new GlError("This account is used by automatic postings, so it stays active.", 409);
  }
  if (!isActive && before.is_group) {
    throw new GlError("A group can't be made inactive; make its accounts inactive instead.", 409);
  }
  if (!isActive && before.is_active) {
    const bank = await linkedFinancialAccount(id);
    if (bank) throw new GlError(`This is the ledger account of "${bank}" in Accounting → Accounts, so it stays active.`, 409);
    const mapped = await mappedCategoryCount(id);
    if (mapped > 0) throw new GlError(mappedMessage(mapped, "then make it inactive"), 409);
  }

  await query(`UPDATE gl_accounts SET name = $1, description = $2, is_active = $3, updated_at = now() WHERE id = $4`, [
    name,
    description,
    isActive,
    id,
  ]);
  await logFieldDiffs(
    "gl_account",
    id,
    { name: before.name, description: before.description, is_active: before.is_active },
    { name, description, is_active: isActive },
    ["name", "description", "is_active"],
    input.actor.id,
    input.actor.username
  );
  return (await getGlAccount(id))!;
}

// Only an account nothing depends on: no postings, no accounts under it, and
// no automatic-posting role. Anything else is made inactive instead.
export async function deleteGlAccount(id: number, actor: { id: number; username: string }): Promise<void> {
  const account = await getGlAccount(id);
  if (!account) throw new GlError(goneMessage("account"), 404);
  if (account.system_key) throw new GlError("This account is used by automatic postings, so it can't be deleted.", 409);
  if (account.has_postings) throw new GlError("This account has postings. Make it inactive instead.", 409);
  const children = await query(`SELECT 1 FROM gl_accounts WHERE parent_id = $1 LIMIT 1`, [id]);
  if (children.rows.length > 0) throw new GlError("This group still has accounts under it.", 409);
  const bank = await linkedFinancialAccount(id);
  if (bank) throw new GlError(`This is the ledger account of "${bank}" in Accounting → Accounts. Delete that account there instead.`, 409);
  const mapped = await mappedCategoryCount(id);
  if (mapped > 0) throw new GlError(mappedMessage(mapped, "then delete it"), 409);

  const res = await query(`DELETE FROM gl_accounts WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM gl_journal_lines WHERE account_id = $1)`, [id]);
  if (res.rowCount === 0) throw new GlError("This account has postings. Make it inactive instead.", 409);
  await insertAuditLog({
    entityType: "gl_account",
    entityId: id,
    field: "deleted",
    oldValue: `${account.code} ${account.name}`,
    newValue: null,
    actorId: actor.id,
    actorUsername: actor.username,
  });
}
