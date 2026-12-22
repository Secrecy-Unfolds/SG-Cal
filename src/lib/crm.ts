// Customer Relations in Sales & CRM (0.5.113, docs/erp-v6-roadmap.md "The
// user's list of 2026-12-15", item 3), part 1: customers and prospects, and
// the people there.
//
// A customer is a row of the shared `customers` list (Sales orders and
// Accounting invoices use it too) plus its relationship profile
// (crm_accounts, one per customer, made by the schema's trigger). Only Sales
// reads the profile and the people. Accounting sees a customer only once
// it's in_accounting (lib/customers.ts): everything Accounting added, and a
// prospect Sales has handed over.
import { query, withTransaction } from "@/lib/db";
import { assertNothingUnder } from "@/lib/inUse";
import { DEFAULT_PAGE_SIZE, fromWindowedRows, toLimitOffset, type PaginatedResult } from "@/lib/pagination";
import type {
  CrmAccountInput,
  CrmBidDecision,
  CrmContactInput,
  CrmDecisionRole,
  CrmOpportunityInput,
  CrmOrgType,
  CrmSource,
  CrmStage,
  CrmStatus,
} from "@/lib/crmDisplay";
import { probabilityForStage } from "@/lib/crmDisplay";
import { todayMuscat } from "@/lib/time";

export class CrmConflictError extends Error {
  readonly status = 409;
}

export function isCrmConflictError(err: unknown): err is CrmConflictError {
  return err instanceof CrmConflictError;
}

export type CrmAccountRow = {
  id: number;
  name: string;
  contact: string;
  email: string;
  address: string;
  vatin: string;
  in_accounting: boolean;
  org_type: CrmOrgType;
  country: string;
  status: CrmStatus;
  owner_id: number | null;
  owner_name: string | null;
  website: string;
  phone: string;
  notes: string;
  primary_contact: string | null;
  contact_count: number;
  order_count: number;
  invoice_count: number;
  // 0.5.114: its opportunities, open and closed.
  opportunity_count: number;
  // 0.5.120: its budget cycle (months 1-12) and where it operates.
  fiscal_year_start_month: number | null;
  budget_prep_month: number | null;
  budget_approval_month: number | null;
  budget_notes: string;
  operating_areas: string[];
  created_at: Date;
  updated_at: Date;
};

const ACCOUNT_SELECT = `
  SELECT c.id, c.name, c.contact, c.email, c.address, c.vatin, c.in_accounting,
         a.org_type, a.country, a.status, a.owner_id, COALESCE(NULLIF(u.name, ''), u.username) AS owner_name,
         a.website, a.phone, a.notes,
         pc.name AS primary_contact,
         (SELECT COUNT(*) FROM crm_contacts x WHERE x.customer_id = c.id)::int AS contact_count,
         (SELECT COUNT(*) FROM sales_orders so WHERE so.customer_id = c.id)::int AS order_count,
         (SELECT COUNT(*) FROM issued_invoices i WHERE i.customer_id = c.id)::int AS invoice_count,
         (SELECT COUNT(*) FROM crm_opportunities x WHERE x.customer_id = c.id)::int AS opportunity_count,
         a.fiscal_year_start_month, a.budget_prep_month, a.budget_approval_month, a.budget_notes, a.operating_areas,
         c.created_at, a.updated_at
  FROM customers c
  JOIN crm_accounts a ON a.customer_id = c.id
  LEFT JOIN users u ON u.id = a.owner_id
  LEFT JOIN crm_contacts pc ON pc.customer_id = c.id AND pc.is_primary
`;

export type CrmAccountFilters = {
  search?: string;
  status?: CrmStatus | null;
  orgType?: CrmOrgType | null;
  ownerId?: number | null;
};

export async function listCrmAccounts(
  filters: CrmAccountFilters = {},
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
): Promise<PaginatedResult<CrmAccountRow>> {
  const { limit, offset } = toLimitOffset(page, pageSize);
  const where: string[] = ["true"];
  const params: unknown[] = [limit, offset];
  const search = filters.search?.trim();
  if (search) {
    params.push(search);
    const p = `$${params.length}`;
    where.push(
      `(c.name ILIKE '%' || ${p} || '%' OR c.contact ILIKE '%' || ${p} || '%' OR c.email ILIKE '%' || ${p} || '%'
        OR a.country ILIKE '%' || ${p} || '%'
        OR EXISTS (SELECT 1 FROM crm_contacts x WHERE x.customer_id = c.id AND (x.name ILIKE '%' || ${p} || '%' OR x.title ILIKE '%' || ${p} || '%')))`
    );
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`a.status = $${params.length}`);
  }
  if (filters.orgType) {
    params.push(filters.orgType);
    where.push(`a.org_type = $${params.length}`);
  }
  if (filters.ownerId) {
    params.push(filters.ownerId);
    where.push(`a.owner_id = $${params.length}`);
  }
  const res = await query<CrmAccountRow & { total_count: string }>(
    `SELECT *, COUNT(*) OVER() AS total_count FROM (${ACCOUNT_SELECT} WHERE ${where.join(" AND ")}) t
     ORDER BY lower(t.name), t.id LIMIT $1 OFFSET $2`,
    params
  );
  return fromWindowedRows(res.rows);
}

// Every customer and prospect, by name, with its owner's username (0.5.119:
// the import's "Download current records" and the pipeline export).
export async function listAllCrmAccounts(): Promise<(CrmAccountRow & { owner_username: string | null })[]> {
  const res = await query<CrmAccountRow & { owner_username: string | null }>(
    `SELECT t.*, ou.username AS owner_username FROM (${ACCOUNT_SELECT}) t
     LEFT JOIN users ou ON ou.id = t.owner_id
     ORDER BY lower(t.name), t.id`
  );
  return res.rows;
}

// How many are at each status (the list's filter chips).
export async function countCrmAccountsByStatus(): Promise<Partial<Record<CrmStatus, number>>> {
  const res = await query<{ status: CrmStatus; n: number }>(`SELECT status, COUNT(*)::int AS n FROM crm_accounts GROUP BY status`);
  return Object.fromEntries(res.rows.map((r) => [r.status, r.n]));
}

export async function getCrmAccount(id: number): Promise<CrmAccountRow | null> {
  const res = await query<CrmAccountRow>(`${ACCOUNT_SELECT} WHERE c.id = $1`, [id]);
  return res.rows[0] ?? null;
}

async function assertNameFree(name: string, exceptId: number | null): Promise<void> {
  const clash = await query<{ name: string }>(
    `SELECT name FROM customers WHERE lower(btrim(name)) = lower(btrim($1)) AND ($2::int IS NULL OR id <> $2) LIMIT 1`,
    [name, exceptId]
  );
  if (clash.rows.length > 0) throw new CrmConflictError(`There's already a customer called "${clash.rows[0].name}"`);
}

async function assertOwnerExists(ownerId: number | null): Promise<void> {
  if (ownerId === null) return;
  const res = await query(`SELECT 1 FROM users WHERE id = $1`, [ownerId]);
  if (res.rowCount === 0) throw new CrmConflictError("That owner's account no longer exists; choose another");
}

// A customer Sales adds is a prospect to Accounting until handed over
// (in_accounting false), whatever its status here.
export async function createCrmAccount(input: CrmAccountInput, createdBy: number): Promise<CrmAccountRow> {
  await assertNameFree(input.name, null);
  await assertOwnerExists(input.ownerId);
  const id = await withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO customers (name, contact, email, address, vatin, created_by, in_accounting)
       VALUES ($1, $2, $3, $4, $5, $6, false) RETURNING id`,
      [input.name, input.contact, input.email, input.address, input.vatin, createdBy]
    );
    const customerId = res.rows[0].id;
    await client.query(
      `UPDATE crm_accounts SET org_type = $2, status = $3, country = $4, owner_id = $5, website = $6, phone = $7,
              notes = $8, updated_at = now()
       WHERE customer_id = $1`,
      [customerId, input.orgType, input.status, input.country, input.ownerId, input.website, input.phone, input.notes]
    );
    return customerId;
  });
  const created = await getCrmAccount(id);
  if (!created) throw new Error("Failed to load the new customer");
  return created;
}

export async function updateCrmAccount(id: number, input: CrmAccountInput): Promise<CrmAccountRow | null> {
  const current = await getCrmAccount(id);
  if (!current) return null;
  await assertNameFree(input.name, id);
  await assertOwnerExists(input.ownerId);
  // 0.5.124: a partner agreement belongs to a Partner.
  if (current.org_type === "partner" && input.orgType !== "partner") {
    const agreement = await query(`SELECT 1 FROM crm_partners WHERE customer_id = $1`, [id]);
    if ((agreement.rowCount ?? 0) > 0) {
      throw new CrmConflictError("It has a partner agreement, so it stays a Partner. Remove the agreement first (Partner agreement → Remove).");
    }
  }
  await withTransaction(async (client) => {
    await client.query(`UPDATE customers SET name = $2, contact = $3, email = $4, address = $5, vatin = $6 WHERE id = $1`, [
      id,
      input.name,
      input.contact,
      input.email,
      input.address,
      input.vatin,
    ]);
    await client.query(
      `UPDATE crm_accounts SET org_type = $2, status = $3, country = $4, owner_id = $5, website = $6, phone = $7,
              notes = $8, updated_at = now()
       WHERE customer_id = $1`,
      [id, input.orgType, input.status, input.country, input.ownerId, input.website, input.phone, input.notes]
    );
  });
  return getCrmAccount(id);
}

// "Send to Accounting": Accounting can now invoice it. A prospect becomes a
// customer.
export async function sendCrmAccountToAccounting(id: number): Promise<CrmAccountRow | null> {
  await withTransaction(async (client) => {
    await client.query(`UPDATE customers SET in_accounting = true WHERE id = $1`, [id]);
    await client.query(`UPDATE crm_accounts SET status = 'active', updated_at = now() WHERE customer_id = $1 AND status = 'prospect'`, [id]);
  });
  return getCrmAccount(id);
}

// The same hand-over when a sales order of a prospect is confirmed (an order
// is real business): lib/sales.ts calls it inside its own transaction.
export async function handOverCustomerOfOrder(
  client: { query: (text: string, params?: unknown[]) => Promise<unknown> },
  orderId: number
): Promise<void> {
  await client.query(
    `UPDATE customers c SET in_accounting = true FROM sales_orders o
     WHERE o.id = $1 AND c.id = o.customer_id AND NOT c.in_accounting`,
    [orderId]
  );
  await client.query(
    `UPDATE crm_accounts a SET status = 'active', updated_at = now() FROM sales_orders o
     WHERE o.id = $1 AND a.customer_id = o.customer_id AND a.status = 'prospect'`,
    [orderId]
  );
}

// Sales deletes only what Accounting can't see and nothing points at: a
// customer in Accounting's list is Accounting's to delete there (which keeps
// it here if Sales holds anything on it; lib/customers.ts).
export async function deleteCrmAccount(id: number): Promise<boolean> {
  const row = await getCrmAccount(id);
  if (!row) return false;
  if (row.in_accounting) {
    throw new CrmConflictError("This customer is in Accounting's list. It can only be deleted there (Accounting → Customers).");
  }
  assertNothingUnder("customer", [
    { count: row.invoice_count, one: "invoice", many: "invoices" },
    { count: row.order_count, one: "sales order", many: "sales orders" },
  ]);
  // 0.5.124: an approved or paid partner commission, on its deals or as the
  // partner, stays on record.
  const settled = await query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM crm_commissions k JOIN crm_opportunities o ON o.id = k.opportunity_id
     WHERE k.approved_at IS NOT NULL AND (o.customer_id = $1 OR k.partner_id = $1)`,
    [id]
  );
  const n = settled.rows[0]?.n ?? 0;
  if (n > 0) {
    throw new CrmConflictError(
      `It has ${n === 1 ? "an approved or paid partner commission" : `${n} approved or paid partner commissions`} on record, so it can't be deleted.`
    );
  }
  const res = await query(`DELETE FROM customers WHERE id = $1 AND NOT in_accounting`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// Whether Sales keeps anything of its own on this customer: people, or a
// profile someone filled in (0.5.120: its budget cycle, areas, fleet and
// needs too; 0.5.124: a partner agreement). Accounting's delete then only
// takes it off Accounting's list.
export async function crmHoldsData(customerId: number): Promise<boolean> {
  const res = await query(
    `SELECT 1 FROM crm_accounts a
     WHERE a.customer_id = $1
       AND (a.owner_id IS NOT NULL OR a.notes <> '' OR a.website <> '' OR a.phone <> '' OR a.country <> ''
            OR a.org_type <> 'other' OR a.status <> 'active'
            OR a.fiscal_year_start_month IS NOT NULL OR a.budget_prep_month IS NOT NULL OR a.budget_approval_month IS NOT NULL
            OR a.budget_notes <> '' OR cardinality(a.operating_areas) > 0
            OR EXISTS (SELECT 1 FROM crm_assets x WHERE x.customer_id = a.customer_id)
            OR EXISTS (SELECT 1 FROM crm_needs x WHERE x.customer_id = a.customer_id)
            OR EXISTS (SELECT 1 FROM crm_contacts x WHERE x.customer_id = a.customer_id)
            OR EXISTS (SELECT 1 FROM crm_opportunities x WHERE x.customer_id = a.customer_id)
            OR EXISTS (SELECT 1 FROM crm_activities x WHERE x.customer_id = a.customer_id)
            OR EXISTS (SELECT 1 FROM crm_partners x WHERE x.customer_id = a.customer_id))`,
    [customerId]
  );
  return (res.rowCount ?? 0) > 0;
}

// ---- The people there ----

export type CrmContactRow = {
  id: number;
  customer_id: number;
  name: string;
  title: string;
  decision_role: CrmDecisionRole;
  email: string;
  phone: string;
  notes: string;
  is_primary: boolean;
  created_at: Date;
};

const CONTACT_COLUMNS = "id, customer_id, name, title, decision_role, email, phone, notes, is_primary, created_at";

export async function listCrmContacts(customerId: number): Promise<CrmContactRow[]> {
  const res = await query<CrmContactRow>(
    `SELECT ${CONTACT_COLUMNS} FROM crm_contacts WHERE customer_id = $1 ORDER BY is_primary DESC, lower(name), id`,
    [customerId]
  );
  return res.rows;
}

// Everyone at every customer, by customer then name (0.5.119: the people
// import's "Download current records").
export async function listAllCrmContacts(): Promise<(CrmContactRow & { customer_name: string })[]> {
  const res = await query<CrmContactRow & { customer_name: string }>(
    `SELECT ${CONTACT_COLUMNS.split(", ").map((c) => `x.${c}`).join(", ")}, c.name AS customer_name
     FROM crm_contacts x JOIN customers c ON c.id = x.customer_id
     ORDER BY lower(c.name), x.is_primary DESC, lower(x.name), x.id`
  );
  return res.rows;
}

export async function getCrmContact(id: number): Promise<CrmContactRow | null> {
  const res = await query<CrmContactRow>(`SELECT ${CONTACT_COLUMNS} FROM crm_contacts WHERE id = $1`, [id]);
  return res.rows[0] ?? null;
}

// The first person added is the main contact; marking another one main
// takes it off the previous one (one per customer, also a unique index).
// Null when the customer is gone.
export async function createCrmContact(customerId: number, input: CrmContactInput, createdBy: number): Promise<CrmContactRow | null> {
  const id = await withTransaction(async (client) => {
    // Locks the profile, so two people added at once can't both be main.
    const acct = await client.query(`SELECT 1 FROM crm_accounts WHERE customer_id = $1 FOR UPDATE`, [customerId]);
    if (acct.rowCount === 0) return null;
    const others = await client.query(`SELECT 1 FROM crm_contacts WHERE customer_id = $1 LIMIT 1`, [customerId]);
    const primary = input.isPrimary || others.rowCount === 0;
    if (primary) await client.query(`UPDATE crm_contacts SET is_primary = false WHERE customer_id = $1 AND is_primary`, [customerId]);
    const res = await client.query<{ id: number }>(
      `INSERT INTO crm_contacts (customer_id, name, title, decision_role, email, phone, notes, is_primary, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [customerId, input.name, input.title, input.decisionRole, input.email, input.phone, input.notes, primary, createdBy]
    );
    await client.query(`UPDATE crm_accounts SET updated_at = now() WHERE customer_id = $1`, [customerId]);
    return res.rows[0].id;
  });
  return id === null ? null : getCrmContact(id);
}

export async function updateCrmContact(id: number, input: CrmContactInput): Promise<CrmContactRow | null> {
  const current = await getCrmContact(id);
  if (!current) return null;
  await withTransaction(async (client) => {
    await client.query(`SELECT 1 FROM crm_accounts WHERE customer_id = $1 FOR UPDATE`, [current.customer_id]);
    if (input.isPrimary && !current.is_primary) {
      await client.query(`UPDATE crm_contacts SET is_primary = false WHERE customer_id = $1 AND is_primary`, [current.customer_id]);
    }
    await client.query(
      `UPDATE crm_contacts SET name = $2, title = $3, decision_role = $4, email = $5, phone = $6, notes = $7, is_primary = $8
       WHERE id = $1`,
      [id, input.name, input.title, input.decisionRole, input.email, input.phone, input.notes, input.isPrimary]
    );
    await client.query(`UPDATE crm_accounts SET updated_at = now() WHERE customer_id = $1`, [current.customer_id]);
  });
  return getCrmContact(id);
}

export async function deleteCrmContact(id: number): Promise<boolean> {
  const res = await query(`DELETE FROM crm_contacts WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// ---- Pickers ----

export type CrmOwnerOption = { id: number; name: string };

// Anyone with an account can own a customer relationship; shown by name.
export async function listCrmOwnerOptions(): Promise<CrmOwnerOption[]> {
  const res = await query<CrmOwnerOption>(
    `SELECT id, COALESCE(NULLIF(name, ''), username) AS name FROM users ORDER BY lower(COALESCE(NULLIF(name, ''), username))`
  );
  return res.rows;
}

// ---- The opportunity pipeline (0.5.114, part 2) ----

export type CrmOpportunityRow = {
  id: number;
  customer_id: number;
  customer_name: string;
  name: string;
  offering: string;
  stage: CrmStage;
  value: string;
  currency: string;
  probability: number;
  expected_close_on: string | null;
  owner_id: number | null;
  owner_name: string | null;
  source: CrmSource;
  lost_reason: string;
  closed_on: string | null;
  notes: string;
  // 0.5.116: a tender's submission deadline and bid decision, when it has
  // tender details.
  tender_deadline: Date | null;
  bid_decision: CrmBidDecision | null;
  // 0.5.121: the exhibition or campaign it came from, if any.
  event_id: number | null;
  event_name: string | null;
  created_at: Date;
  updated_at: Date;
};

const OPPORTUNITY_SELECT = `
  SELECT o.id, o.customer_id, c.name AS customer_name, o.name, o.offering, o.stage, o.value::text AS value, o.currency,
         o.probability, o.expected_close_on::text AS expected_close_on, o.owner_id,
         COALESCE(NULLIF(u.name, ''), u.username) AS owner_name, o.source, o.lost_reason, o.closed_on::text AS closed_on,
         o.notes, t.submission_deadline AS tender_deadline, t.decision AS bid_decision, o.event_id, ev.name AS event_name,
         o.created_at, o.updated_at
  FROM crm_opportunities o
  JOIN customers c ON c.id = o.customer_id
  LEFT JOIN users u ON u.id = o.owner_id
  LEFT JOIN crm_tenders t ON t.opportunity_id = o.id
  LEFT JOIN crm_events ev ON ev.id = o.event_id
`;

export type CrmOpportunityFilters = { customerId?: number | null };

// Every opportunity (or one customer's): the pipeline is the company's
// whole sales picture, so it's read in one go; anyone who can open Sales
// sees all of it. Open ones by expected close date, then the closed ones.
export async function listCrmOpportunities(filters: CrmOpportunityFilters = {}): Promise<CrmOpportunityRow[]> {
  const params: unknown[] = [];
  const where: string[] = ["true"];
  if (filters.customerId) {
    params.push(filters.customerId);
    where.push(`o.customer_id = $${params.length}`);
  }
  const res = await query<CrmOpportunityRow>(
    `${OPPORTUNITY_SELECT} WHERE ${where.join(" AND ")}
     ORDER BY (o.stage IN ('won', 'lost')), o.closed_on DESC NULLS LAST, o.expected_close_on NULLS LAST, lower(o.name), o.id`,
    params
  );
  return res.rows;
}

export async function getCrmOpportunity(id: number): Promise<CrmOpportunityRow | null> {
  const res = await query<CrmOpportunityRow>(`${OPPORTUNITY_SELECT} WHERE o.id = $1`, [id]);
  return res.rows[0] ?? null;
}

type Queryable = { query: (text: string, params?: unknown[]) => Promise<unknown> };

// 0.5.124: how many partner commissions on this deal are approved or paid.
// Those stay on record: the deal can't be deleted, or reopened from Won,
// until they're undone (lib/crmPartners.ts).
async function settledCommissions(opportunityId: number): Promise<number> {
  const res = await query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM crm_commissions WHERE opportunity_id = $1 AND approved_at IS NOT NULL`,
    [opportunityId]
  );
  return res.rows[0]?.n ?? 0;
}

async function assertCanLeaveWon(current: CrmOpportunityRow, stage: CrmStage): Promise<void> {
  if (current.stage !== "won" || stage === "won") return;
  if ((await settledCommissions(current.id)) > 0) {
    throw new CrmConflictError(
      "A partner's commission on this deal is approved or paid. Undo it under Partners and commission before reopening the deal."
    );
  }
}

// Won makes a prospect a customer here (Accounting still gets it only when
// it's sent there or its order is confirmed).
async function afterStage(client: Queryable, customerId: number, stage: CrmStage): Promise<void> {
  if (stage !== "won") return;
  await client.query(
    `UPDATE crm_accounts SET status = 'active', updated_at = now() WHERE customer_id = $1 AND status = 'prospect'`,
    [customerId]
  );
}

// Reaching Won or Lost dates it today (kept while it stays there);
// reopening clears the date.
const CLOSED_ON_SQL = (stageParam: string, todayParam: string) =>
  `CASE WHEN ${stageParam} IN ('won', 'lost') THEN COALESCE(CASE WHEN stage = ${stageParam} THEN closed_on END, ${todayParam}::date) ELSE NULL END`;

// Null when the customer is gone.
export async function createCrmOpportunity(input: CrmOpportunityInput, createdBy: number): Promise<CrmOpportunityRow | null> {
  if (!(await getCrmAccount(input.customerId))) return null;
  await assertOwnerExists(input.ownerId);
  const closed = input.stage === "won" || input.stage === "lost" ? todayMuscat() : null;
  const id = await withTransaction(async (client) => {
    const res = await client.query<{ id: number }>(
      `INSERT INTO crm_opportunities (customer_id, name, offering, stage, value, currency, probability, expected_close_on,
                                      owner_id, source, lost_reason, closed_on, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [
        input.customerId,
        input.name,
        input.offering,
        input.stage,
        input.value,
        input.currency,
        input.probability,
        input.expectedCloseOn,
        input.ownerId,
        input.source,
        input.lostReason,
        closed,
        input.notes,
        createdBy,
      ]
    );
    await afterStage(client, input.customerId, input.stage);
    return res.rows[0].id;
  });
  return getCrmOpportunity(id);
}

// The customer can't change: an opportunity stays with the one it was made
// for.
export async function updateCrmOpportunity(id: number, input: CrmOpportunityInput): Promise<CrmOpportunityRow | null> {
  const current = await getCrmOpportunity(id);
  if (!current) return null;
  if (current.customer_id !== input.customerId) throw new CrmConflictError("An opportunity stays with its customer");
  await assertOwnerExists(input.ownerId);
  await assertCanLeaveWon(current, input.stage);
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE crm_opportunities
          SET name = $2, offering = $3, stage = $4, value = $5, currency = $6, probability = $7, expected_close_on = $8,
              owner_id = $9, source = $10, lost_reason = $11, notes = $12,
              closed_on = ${CLOSED_ON_SQL("$4", "$13")}, updated_at = now()
        WHERE id = $1`,
      [
        id,
        input.name,
        input.offering,
        input.stage,
        input.value,
        input.currency,
        input.probability,
        input.expectedCloseOn,
        input.ownerId,
        input.source,
        input.lostReason,
        input.notes,
        todayMuscat(),
      ]
    );
    await afterStage(client, current.customer_id, input.stage);
  });
  return getCrmOpportunity(id);
}

// The board's "Move to": the stage, its default probability (On hold keeps
// the current one), and for Lost the reason. Null when it's gone.
export async function moveCrmOpportunity(id: number, stage: CrmStage, lostReason: string): Promise<CrmOpportunityRow | null> {
  const current = await getCrmOpportunity(id);
  if (!current) return null;
  if (stage === "lost" && !lostReason.trim()) throw new CrmConflictError("Say why it was lost");
  await assertCanLeaveWon(current, stage);
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE crm_opportunities
          SET stage = $2, probability = $3, lost_reason = $4, closed_on = ${CLOSED_ON_SQL("$2", "$5")}, updated_at = now()
        WHERE id = $1`,
      [id, stage, probabilityForStage(stage, current.probability), stage === "lost" ? lostReason.trim().slice(0, 1000) : "", todayMuscat()]
    );
    await afterStage(client, current.customer_id, stage);
  });
  return getCrmOpportunity(id);
}

export async function removeCrmOpportunity(id: number): Promise<boolean> {
  const settled = await settledCommissions(id);
  if (settled > 0) {
    throw new CrmConflictError(
      `It has ${settled === 1 ? "an approved or paid partner commission" : `${settled} approved or paid partner commissions`} on record, so it can't be deleted.`
    );
  }
  const res = await query(`DELETE FROM crm_opportunities WHERE id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}
