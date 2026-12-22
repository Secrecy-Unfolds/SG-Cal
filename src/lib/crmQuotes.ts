// Customer Relations, item 5 (0.5.117, docs/erp-v6-roadmap.md "The user's
// list of 2026-12-15"): quotations. Versions per opportunity, each with its
// lines. Draft → Sent → Accepted or Rejected (or Superseded by a newer sent
// version); a sent one past its validity date is Expired (worked out, not
// stored). Accepting makes a draft sales order, marks the opportunity Won
// and hands the customer to Accounting, in one transaction.
import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { todayMuscat } from "@/lib/time";
import { roundMoney } from "@/lib/moneyPrecision";
import { CrmConflictError, getCrmOpportunity } from "@/lib/crm";
import {
  orderUnitPriceFromQuoteLine,
  quoteLineAmounts,
  quoteNumber,
  quoteShownStatus,
  type CrmQuoteInput,
  type CrmQuoteStatus,
} from "@/lib/crmDisplay";
import type { VatType } from "@/lib/invoicesDisplay";

export type CrmQuoteRow = {
  id: number;
  opportunity_id: number;
  version: number;
  quote_number: string;
  status: CrmQuoteStatus;
  currency: string;
  quote_date: string;
  valid_until: string | null;
  terms: string;
  notes: string;
  sent_at: Date | null;
  decided_at: Date | null;
  decided_by_name: string | null;
  reject_reason: string;
  sales_order_id: number | null;
  sales_order_number: string | null;
  subtotal: string;
  vat: string;
  total: string;
  created_by_name: string | null;
  created_at: Date;
};

export type CrmQuoteItemRow = {
  id: number;
  quote_id: number;
  description: string;
  quantity: string;
  unit_price: string;
  discount_pct: string;
  vat_type: VatType;
  vat_rate: string;
  line_amount: string;
  vat_amount: string;
  sort_order: number;
};

const USER_NAME = (alias: string) => `COALESCE(NULLIF(${alias}.name, ''), ${alias}.username)`;

const QUOTE_SELECT = `
  SELECT q.id, q.opportunity_id, q.version, q.quote_number, q.status, q.currency, q.quote_date::text AS quote_date,
         q.valid_until::text AS valid_until, q.terms, q.notes, q.sent_at, q.decided_at, ${USER_NAME("du")} AS decided_by_name,
         q.reject_reason, so.id AS sales_order_id, so.order_number AS sales_order_number,
         COALESCE((SELECT SUM(i.line_amount) FROM crm_quote_items i WHERE i.quote_id = q.id), 0)::text AS subtotal,
         COALESCE((SELECT SUM(i.vat_amount) FROM crm_quote_items i WHERE i.quote_id = q.id), 0)::text AS vat,
         COALESCE((SELECT SUM(i.line_amount + i.vat_amount) FROM crm_quote_items i WHERE i.quote_id = q.id), 0)::text AS total,
         ${USER_NAME("cb")} AS created_by_name, q.created_at
  FROM crm_quotes q
  LEFT JOIN users du ON du.id = q.decided_by
  LEFT JOIN users cb ON cb.id = q.created_by
  LEFT JOIN sales_orders so ON so.id = q.sales_order_id
`;

export async function listCrmQuotes(opportunityId: number): Promise<CrmQuoteRow[]> {
  const res = await query<CrmQuoteRow>(`${QUOTE_SELECT} WHERE q.opportunity_id = $1 ORDER BY q.version DESC`, [opportunityId]);
  return res.rows;
}

export async function getCrmQuote(id: number): Promise<CrmQuoteRow | null> {
  const res = await query<CrmQuoteRow>(`${QUOTE_SELECT} WHERE q.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function listCrmQuoteItems(quoteId: number): Promise<CrmQuoteItemRow[]> {
  const res = await query<CrmQuoteItemRow>(
    `SELECT id, quote_id, description, quantity::text AS quantity, unit_price::text AS unit_price, discount_pct::text AS discount_pct,
            vat_type, vat_rate::text AS vat_rate, line_amount::text AS line_amount, vat_amount::text AS vat_amount, sort_order
     FROM crm_quote_items WHERE quote_id = $1 ORDER BY sort_order, id`,
    [quoteId]
  );
  return res.rows;
}

// Every opportunity's quotation lines, for the editor's "start from the
// latest version" (one call for the opportunity page).
export async function listCrmQuoteItemsForOpportunity(opportunityId: number): Promise<CrmQuoteItemRow[]> {
  const res = await query<CrmQuoteItemRow>(
    `SELECT i.id, i.quote_id, i.description, i.quantity::text AS quantity, i.unit_price::text AS unit_price,
            i.discount_pct::text AS discount_pct, i.vat_type, i.vat_rate::text AS vat_rate, i.line_amount::text AS line_amount,
            i.vat_amount::text AS vat_amount, i.sort_order
     FROM crm_quote_items i JOIN crm_quotes q ON q.id = i.quote_id
     WHERE q.opportunity_id = $1 ORDER BY i.quote_id, i.sort_order, i.id`,
    [opportunityId]
  );
  return res.rows;
}

async function insertItems(client: PoolClient, quoteId: number, input: CrmQuoteInput): Promise<void> {
  await client.query(`DELETE FROM crm_quote_items WHERE quote_id = $1`, [quoteId]);
  let sort = 0;
  for (const l of input.lines) {
    const a = quoteLineAmounts(l, input.currency);
    await client.query(
      `INSERT INTO crm_quote_items (quote_id, description, quantity, unit_price, discount_pct, vat_type, vat_rate, line_amount, vat_amount, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [quoteId, l.description, l.quantity, l.unitPrice, l.discountPct, l.vatType, a.vatRate, a.net, a.vat, sort++]
    );
  }
}

// The next version of the opportunity's quotation, as a draft. Null when
// the opportunity is gone.
export async function createCrmQuote(opportunityId: number, input: CrmQuoteInput, actorId: number): Promise<CrmQuoteRow | null> {
  if (!(await getCrmOpportunity(opportunityId))) return null;
  const id = await withTransaction(async (client) => {
    // Locks the opportunity, so two new versions at once get different numbers.
    await client.query(`SELECT 1 FROM crm_opportunities WHERE id = $1 FOR UPDATE`, [opportunityId]);
    const next = await client.query<{ v: number }>(
      `SELECT COALESCE(MAX(version), 0) + 1 AS v FROM crm_quotes WHERE opportunity_id = $1`,
      [opportunityId]
    );
    const version = next.rows[0].v;
    const res = await client.query<{ id: number }>(
      `INSERT INTO crm_quotes (opportunity_id, version, quote_number, currency, quote_date, valid_until, terms, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [opportunityId, version, quoteNumber(opportunityId, version), input.currency, input.quoteDate, input.validUntil, input.terms, input.notes, actorId]
    );
    await insertItems(client, res.rows[0].id, input);
    return res.rows[0].id;
  });
  return getCrmQuote(id);
}

// Only a draft changes. Null when it's gone.
export async function updateCrmQuote(id: number, input: CrmQuoteInput): Promise<CrmQuoteRow | null> {
  const current = await getCrmQuote(id);
  if (!current) return null;
  await withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE crm_quotes SET currency = $2, quote_date = $3, valid_until = $4, terms = $5, notes = $6, updated_at = now()
       WHERE id = $1 AND status = 'draft'`,
      [id, input.currency, input.quoteDate, input.validUntil, input.terms, input.notes]
    );
    if (res.rowCount === 0) throw new CrmConflictError("Only a draft can be changed: make a new version instead");
    await insertItems(client, id, input);
  });
  return getCrmQuote(id);
}

// Draft → Sent; the older versions still open (draft or sent) become
// Superseded.
export async function sendCrmQuote(id: number): Promise<CrmQuoteRow | null> {
  const current = await getCrmQuote(id);
  if (!current) return null;
  await withTransaction(async (client) => {
    const res = await client.query(`UPDATE crm_quotes SET status = 'sent', sent_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft'`, [id]);
    if (res.rowCount === 0) throw new CrmConflictError("Only a draft can be marked sent");
    await client.query(
      `UPDATE crm_quotes SET status = 'superseded', updated_at = now()
       WHERE opportunity_id = $1 AND version < $2 AND status IN ('draft', 'sent')`,
      [current.opportunity_id, current.version]
    );
  });
  return getCrmQuote(id);
}

export async function rejectCrmQuote(id: number, reason: string, actorId: number): Promise<CrmQuoteRow | null> {
  const current = await getCrmQuote(id);
  if (!current) return null;
  const res = await query(
    `UPDATE crm_quotes SET status = 'rejected', reject_reason = $2, decided_at = now(), decided_by = $3, updated_at = now()
     WHERE id = $1 AND status = 'sent'`,
    [id, reason.trim().slice(0, 1000), actorId]
  );
  if (res.rowCount === 0) throw new CrmConflictError("Only a sent quotation can be marked rejected");
  return getCrmQuote(id);
}

// Accepted: a draft sales order with its lines (net unit prices, the
// order having no discount or VAT columns; VAT is set when it's invoiced),
// the opportunity Won at the quotation's value before VAT (0.5.118), the
// customer handed to Accounting, and any other open version Superseded. Returns the order's id; null when it's gone.
export async function acceptCrmQuote(id: number, actorId: number): Promise<{ quote: CrmQuoteRow; salesOrderId: number } | null> {
  const current = await getCrmQuote(id);
  if (!current) return null;
  if (current.status !== "sent") throw new CrmConflictError("Only a sent quotation can be accepted");
  if (quoteShownStatus(current.status, current.valid_until, todayMuscat()) === "expired") {
    throw new CrmConflictError(`It expired on ${current.valid_until}: make a new version with a new date`);
  }
  const opp = await getCrmOpportunity(current.opportunity_id);
  if (!opp) return null;
  const items = await listCrmQuoteItems(id);
  const orderId = await withTransaction(async (client) => {
    const claim = await client.query(
      `UPDATE crm_quotes SET status = 'accepted', decided_at = now(), decided_by = $2, updated_at = now() WHERE id = $1 AND status = 'sent'`,
      [id, actorId]
    );
    if (claim.rowCount === 0) throw new CrmConflictError("It was changed meanwhile: reload the page");
    const dept = await client.query<{ department_id: number | null }>(`SELECT department_id FROM employee_details WHERE user_id = $1`, [actorId]);
    const order = await client.query<{ id: number }>(
      `INSERT INTO sales_orders (customer_id, currency, order_date, notes, created_by, department_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [opp.customer_id, current.currency, todayMuscat(), `From quotation ${current.quote_number} (${opp.name})`, actorId, dept.rows[0]?.department_id ?? null]
    );
    const orderId = order.rows[0].id;
    await client.query(`UPDATE sales_orders SET order_number = $1 WHERE id = $2`, [`SO-${String(orderId).padStart(5, "0")}`, orderId]);
    let sort = 0;
    for (const it of items) {
      const quantity = Number(it.quantity);
      const unitPrice = orderUnitPriceFromQuoteLine(Number(it.line_amount), quantity, current.currency);
      await client.query(
        `INSERT INTO sales_order_items (order_id, description, quantity, unit_price, line_amount, sort_order) VALUES ($1, $2, $3, $4, $5, $6)`,
        [orderId, it.description, quantity, unitPrice, roundMoney(quantity * unitPrice, current.currency), sort++]
      );
    }
    await client.query(`UPDATE crm_quotes SET sales_order_id = $2 WHERE id = $1`, [id, orderId]);
    await client.query(
      `UPDATE crm_quotes SET status = 'superseded', updated_at = now() WHERE opportunity_id = $1 AND id <> $2 AND status IN ('draft', 'sent')`,
      [current.opportunity_id, id]
    );
    // Its value becomes what was sold: the quotation before VAT.
    await client.query(
      `UPDATE crm_opportunities SET stage = 'won', probability = 100, value = $3, currency = $4,
              closed_on = CASE WHEN stage = 'won' THEN closed_on ELSE $2::date END, lost_reason = '', updated_at = now()
       WHERE id = $1`,
      [current.opportunity_id, todayMuscat(), current.subtotal, current.currency]
    );
    await client.query(`UPDATE customers SET in_accounting = true WHERE id = $1 AND NOT in_accounting`, [opp.customer_id]);
    await client.query(
      `UPDATE crm_accounts SET status = 'active', updated_at = now() WHERE customer_id = $1 AND status = 'prospect'`,
      [opp.customer_id]
    );
    return orderId;
  });
  return { quote: (await getCrmQuote(id))!, salesOrderId: orderId };
}

// Only a draft can be deleted.
export async function deleteCrmQuote(id: number): Promise<boolean> {
  const current = await getCrmQuote(id);
  if (!current) return false;
  const res = await query(`DELETE FROM crm_quotes WHERE id = $1 AND status = 'draft'`, [id]);
  if (res.rowCount === 0) throw new CrmConflictError("Only a draft can be deleted; a sent one stays on record");
  return true;
}
