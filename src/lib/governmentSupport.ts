import { query, withTransaction } from "@/lib/db";
import { assertNothingUnder } from "@/lib/inUse";
import { postCapitalEntry } from "@/lib/capital";
import type { SupporterType } from "@/lib/governmentSupportDisplay";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import { relationsHoldData } from "@/lib/relations";

// 0.5.100: the supporters list is shared with Investor & Government
// Relations, and Accounting reads and writes only the rows handed to it
// (`in_accounting`), the same as investors (lib/investors.ts).

export type GovernmentSupporterRow = {
  id: number;
  name: string;
  supporter_type: SupporterType;
  contact: string;
  created_at: Date;
};

// No other call site needs the full list (verified by grep) — converts in
// place, no `...Page` sibling needed.
export async function listGovernmentSupporters(
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<GovernmentSupporterRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const res = await query<GovernmentSupporterRow & { total_count: string }>(
    `SELECT id, name, supporter_type, contact, created_at, COUNT(*) OVER() AS total_count
     FROM government_supporters WHERE in_accounting ORDER BY name LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return fromWindowedRows(res.rows);
}

export async function getGovernmentSupporterById(id: number): Promise<GovernmentSupporterRow | null> {
  const res = await query<GovernmentSupporterRow>(
    `SELECT id, name, supporter_type, contact, created_at FROM government_supporters WHERE id = $1 AND in_accounting`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createGovernmentSupporter(input: {
  name: string;
  supporterType: SupporterType;
  contact: string;
}): Promise<GovernmentSupporterRow> {
  const res = await query<GovernmentSupporterRow>(
    `INSERT INTO government_supporters (name, supporter_type, contact) VALUES ($1, $2, $3)
     RETURNING id, name, supporter_type, contact, created_at`,
    [input.name, input.supporterType, input.contact]
  );
  return res.rows[0];
}

export async function updateGovernmentSupporter(
  id: number,
  input: { name: string; supporterType: SupporterType; contact: string }
): Promise<GovernmentSupporterRow | null> {
  const res = await query<GovernmentSupporterRow>(
    `UPDATE government_supporters SET name = $1, supporter_type = $2, contact = $3 WHERE id = $4 AND in_accounting
     RETURNING id, name, supporter_type, contact, created_at`,
    [input.name, input.supporterType, input.contact, id]
  );
  return res.rows[0] ?? null;
}

// Cascades via the schema's FK: government_support.supporter_id is ON DELETE
// CASCADE. The capital_entries rows those support records posted are kept,
// same as deleteInvestor() in lib/investors.ts.
// Refused while the supporter has support records (0.5.97, lib/inUse.ts).
// 0.5.100: kept, and only taken off Accounting's list, when Investor &
// Government Relations keeps a profile or contact people on it (see
// deleteInvestor in lib/investors.ts).
export async function deleteGovernmentSupporter(id: number): Promise<"deleted" | "removed" | "gone"> {
  if (!(await getGovernmentSupporterById(id))) return "gone";
  const c = (await query<{ records: number }>(`SELECT COUNT(*)::int AS records FROM government_support WHERE supporter_id = $1`, [id])).rows[0];
  assertNothingUnder("supporter", [{ count: c.records, one: "support record", many: "support records" }]);
  if (await relationsHoldData("government", id)) {
    await query(`UPDATE government_supporters SET in_accounting = false WHERE id = $1`, [id]);
    return "removed";
  }
  await query(`DELETE FROM government_supporters WHERE id = $1`, [id]);
  return "deleted";
}

export type GovernmentSupportRow = {
  id: number;
  supporter_id: number;
  supporter_name: string;
  amount: string;
  currency: string;
  date: string;
  expectations: string | null;
  capital_entry_id: number | null;
  created_by: number | null;
  created_by_username: string | null;
  created_at: Date;
};

const SUPPORT_SELECT = `
  SELECT g.id, g.supporter_id, s.name AS supporter_name, g.amount, g.currency, g.date, g.expectations,
         g.capital_entry_id, g.created_by, u.username AS created_by_username, g.created_at
  FROM government_support g
  JOIN government_supporters s ON s.id = g.supporter_id
  LEFT JOIN users u ON u.id = g.created_by
`;

export async function listGovernmentSupport(): Promise<GovernmentSupportRow[]> {
  const res = await query<GovernmentSupportRow>(`${SUPPORT_SELECT} ORDER BY g.date DESC, g.id DESC`);
  return res.rows;
}

export async function listGovernmentSupportForSupporter(supporterId: number): Promise<GovernmentSupportRow[]> {
  const res = await query<GovernmentSupportRow>(`${SUPPORT_SELECT} WHERE g.supporter_id = $1 ORDER BY g.date DESC, g.id DESC`, [
    supporterId,
  ]);
  return res.rows;
}

export async function getGovernmentSupportById(id: number): Promise<GovernmentSupportRow | null> {
  const res = await query<GovernmentSupportRow>(`${SUPPORT_SELECT} WHERE g.id = $1`, [id]);
  return res.rows[0] ?? null;
}

// Auto-posts a matching capital_entries row (source: "government"), same
// pattern as createInvestment() in lib/investors.ts. `expectations` is
// nullable/optional — most government/Royal support has none, per the "no
// expectation of return by default" design.
export async function createGovernmentSupport(input: {
  supporterId: number;
  amount: number;
  currency: string;
  date: string;
  expectations: string | null;
  createdBy: number;
  // 0.5.64: the bank or cash account the money came into (optional).
  financialAccountId?: number | null;
}): Promise<GovernmentSupportRow> {
  const supporter = await getGovernmentSupporterById(input.supporterId);
  if (!supporter) throw new Error("Supporter not found");

  // One transaction (0.4.60) — see postCapitalEntry() in lib/capital.ts.
  const id = await withTransaction(async (client) => {
    const capitalEntryId = await postCapitalEntry(client, {
      source: "government",
      amount: input.amount,
      currency: input.currency,
      date: input.date,
      description: `Support from ${supporter.name}`,
      createdBy: input.createdBy,
      financialAccountId: input.financialAccountId ?? null,
    });
    const res = await client.query<{ id: number }>(
      `INSERT INTO government_support (supporter_id, amount, currency, date, expectations, capital_entry_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [input.supporterId, input.amount, input.currency, input.date, input.expectations, capitalEntryId, input.createdBy]
    );
    return res.rows[0].id;
  });
  const created = await getGovernmentSupportById(id);
  if (!created) throw new Error("Failed to load created government support record");
  return created;
}

export async function deleteGovernmentSupport(id: number): Promise<void> {
  await query(`DELETE FROM government_support WHERE id = $1`, [id]);
}
