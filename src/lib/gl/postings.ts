import type { PoolClient } from "pg";
import { query, withTransaction } from "@/lib/db";
import { isDateInClosedPeriod } from "@/lib/periodClosing";
import { toMuscatDateInput } from "@/lib/time";
import { isGlError } from "@/lib/gl/errors";
import { postJournalEntry, reverseJournalEntry } from "@/lib/gl/journal";
import {
  capitalEntryEntries,
  invoiceEntries,
  payoutEntries,
  sameEntry,
  transactionEntries,
  vendorInvoiceEntries,
  vendorPaymentEntries,
  type CapitalEntrySource,
  type DesiredEntry,
  type InvoiceSource,
  type LiveEntry,
  type PayoutSource,
  type SystemAccounts,
  type TransactionSource,
  type VendorInvoiceSource,
  type VendorPaymentSource,
} from "@/lib/gl/postingRules";
import type { GlSystemKey } from "@/lib/gl/glDisplay";
import { invoiceTotalSql, invoiceVatSql } from "@/lib/invoiceSql";

// Automatic postings (0.5.45, docs/erp-v6-roadmap.md "F4 build plan", slice
// 2). A database trigger queues every change to a source record in
// gl_outbox, in the same transaction as the change (db/schema.sql). Syncing
// a source makes the journal match the record as it stands now:
// - nothing posted yet: post what it implies;
// - posted, and still the same: nothing;
// - posted, and changed or gone: reverse the old entry, post the new one,
//   both in one transaction.
// So posting is idempotent: syncing twice, or a retry after a timeout, never
// posts the same thing twice. A source that can't post yet (no exchange
// rate for its month, a closed period) keeps its queue row with the reason:
// the General Ledger's "Waiting to post" list. The app syncs right after
// each change; the scheduled sweeps retry whatever is left.

export const GL_SOURCE_TYPES = ["transaction", "invoice", "vendor_invoice", "vendor_payment", "capital_entry", "payout"] as const;
export type GlSourceType = (typeof GL_SOURCE_TYPES)[number];
export type GlSourceKey = { type: GlSourceType; id: number };
type Actor = { id: number | null; username: string };

export async function systemAccounts(): Promise<SystemAccounts> {
  const res = await query<{ id: number; system_key: GlSystemKey }>(
    `SELECT id, system_key FROM gl_accounts WHERE system_key IS NOT NULL`
  );
  return Object.fromEntries(res.rows.map((r) => [r.system_key, r.id]));
}

// When automatic posting started (db/schema.sql's gl_live_postings_v1), and
// when converting history started (lib/gl/history.ts, 0.5.47), if it has.
export const HISTORY_CONVERTED_KEY = "gl_history_converted_v1";

export async function ledgerMarks(): Promise<{ since: string | null; convertedAt: string | null }> {
  const res = await query<{ key: string; ran_at: string }>(
    `SELECT key, ran_at::text FROM one_time_migrations WHERE key IN ('gl_live_postings_v1', $1)`,
    [HISTORY_CONVERTED_KEY]
  );
  return {
    since: res.rows.find((r) => r.key === "gl_live_postings_v1")?.ran_at ?? null,
    convertedAt: res.rows.find((r) => r.key === HISTORY_CONVERTED_KEY)?.ran_at ?? null,
  };
}

// Runs one read; a transaction's client, or the pool (lib/gl/history.ts's
// preview).
export type GlReader = (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;

// What a source should post as it stands now, and whether it's history: made
// (and, for a ledger row, decided) before automatic posting started.
export type BuiltSource = { history: boolean; entries: DesiredEntry[] };
type Builder = (id: number, read: GlReader, sys: SystemAccounts, since: string | null) => Promise<BuiltSource>;

// A ledger row is history when it was made and decided before the go-live
// mark (an old pending expense approved since counts as new).
const TRANSACTION_SOURCE_SQL = `
  SELECT t.id, t.date, t.description, t.category, t.amount, t.currency, t.type, t.status,
         t.taxable, t.vat_amount, t.gl_account_id, t.payroll_run_id, t.purchase_order_id,
         t.department_id, t.project_id, t.team_id, t.customer_invoice_id,
         (SELECT m.gl_account_id FROM gl_category_map m
          WHERE m.kind = t.type AND m.category_key = lower(btrim(COALESCE(t.category, '')))) AS mapped_gl_account_id,
         fa.gl_account_id AS bank_gl_account_id,
         EXISTS (SELECT 1 FROM issued_invoices i WHERE i.transaction_id = t.id) AS from_invoice,
         EXISTS (SELECT 1 FROM vendor_invoices v WHERE v.transaction_id = t.id) AS from_vendor_invoice,
         -- 0.5.93: a released payroll batch posts its own rows' money.
         EXISTS (SELECT 1 FROM payroll_runs pr WHERE pr.id = t.payroll_run_id AND pr.status IS NOT NULL) AS from_payroll_batch,
         -- 0.5.84 (A7): depreciating assets bought on its purchase order.
         COALESCE((SELECT json_agg(json_build_object(
            'accountId', ai.gl_account_id, 'cost', ai.purchase_cost::text, 'currency', ai.currency,
            'openedWithCost', EXISTS (SELECT 1 FROM asset_book_entries b WHERE b.inventory_item_id = ai.id AND b.kind = 'opening' AND b.cost > 0)
          ) ORDER BY ai.id)
          FROM inventory_items ai
          WHERE ai.purchase_order_id = t.purchase_order_id AND ai.asset_type = 'depreciating'
            AND ai.gl_account_id IS NOT NULL AND ai.purchase_cost > 0), '[]'::json) AS po_assets,
         ($2::timestamptz IS NOT NULL AND t.created_at < $2::timestamptz
           AND (t.decided_at IS NULL OR t.decided_at < $2::timestamptz)) AS is_history
  FROM accounting_transactions t
  LEFT JOIN financial_accounts fa ON fa.id = t.financial_account_id
  WHERE t.id = $1`;

// 0.5.46. A document is history when it was made before the go-live mark.
// A payment (to a vendor, or to an investor) is history too when the
// document it pays is: posted alone, it would leave payables or a loan
// negative until slice 3 converts the rest.
const INVOICE_SOURCE_SQL = `
  SELECT i.id, i.invoice_number, c.name AS customer_name, i.date, i.currency, i.status,
         ${invoiceTotalSql("i")}::text AS total, ${invoiceVatSql("i")}::text AS vat,
         i.gl_account_id, i.project_id, i.team_id,
         COALESCE(t.date, (i.updated_at AT TIME ZONE 'Asia/Muscat')::date) AS paid_date,
         fa.gl_account_id AS paid_bank_gl_account_id,
         EXISTS (SELECT 1 FROM accounting_transactions r WHERE r.customer_invoice_id = i.id) AS has_payments,
         ($2::timestamptz IS NOT NULL AND i.created_at < $2::timestamptz) AS is_history
  FROM issued_invoices i
  JOIN customers c ON c.id = i.customer_id
  LEFT JOIN accounting_transactions t ON t.id = i.transaction_id
  LEFT JOIN financial_accounts fa ON fa.id = t.financial_account_id
  WHERE i.id = $1`;

const VENDOR_INVOICE_SOURCE_SQL = `
  SELECT vi.id, vi.invoice_number, vi.invoice_date AS date, vi.amount, vi.vat_amount, vi.currency, vi.status,
         po.id AS po_id, po.product_name, po.vendor_name, po.department_id, po.project_id, po.team_id,
         COALESCE((SELECT json_agg(json_build_object(
            'accountId', ai.gl_account_id, 'cost', ai.purchase_cost::text, 'currency', ai.currency,
            'openedWithCost', EXISTS (SELECT 1 FROM asset_book_entries b WHERE b.inventory_item_id = ai.id AND b.kind = 'opening' AND b.cost > 0)
          ) ORDER BY ai.id)
          FROM inventory_items ai
          WHERE ai.purchase_order_id = po.id AND ai.asset_type = 'depreciating'
            AND ai.gl_account_id IS NOT NULL AND ai.purchase_cost > 0), '[]'::json) AS po_assets,
         ($2::timestamptz IS NOT NULL AND vi.created_at < $2::timestamptz) AS is_history
  FROM vendor_invoices vi
  JOIN purchase_orders po ON po.id = vi.purchase_order_id
  WHERE vi.id = $1`;

const VENDOR_PAYMENT_SOURCE_SQL = `
  SELECT p.id, p.date, p.amount, vi.currency, vi.invoice_number,
         po.id AS po_id, po.vendor_name, po.department_id, po.project_id, po.team_id,
         fa.gl_account_id AS bank_gl_account_id,
         ($2::timestamptz IS NOT NULL AND (p.created_at < $2::timestamptz OR vi.created_at < $2::timestamptz)) AS is_history
  FROM vendor_payments p
  JOIN vendor_invoices vi ON vi.id = p.vendor_invoice_id
  JOIN purchase_orders po ON po.id = vi.purchase_order_id
  LEFT JOIN financial_accounts fa ON fa.id = p.financial_account_id
  WHERE p.id = $1`;

const CAPITAL_ENTRY_SOURCE_SQL = `
  SELECT c.id, c.source, c.amount, c.currency, c.date, c.description,
         (SELECT inv.investment_type FROM investments inv WHERE inv.capital_entry_id = c.id ORDER BY inv.id LIMIT 1) AS investment_type,
         fa.gl_account_id AS bank_gl_account_id,
         ($2::timestamptz IS NOT NULL AND c.created_at < $2::timestamptz) AS is_history
  FROM capital_entries c
  LEFT JOIN financial_accounts fa ON fa.id = c.financial_account_id
  WHERE c.id = $1`;

const PAYOUT_SOURCE_SQL = `
  SELECT p.id, p.amount, p.currency, p.date, i.investment_type, inv.name AS investor_name,
         fa.gl_account_id AS bank_gl_account_id,
         ($2::timestamptz IS NOT NULL AND (p.created_at < $2::timestamptz OR i.created_at < $2::timestamptz)) AS is_history
  FROM investment_payouts p
  JOIN investments i ON i.id = p.investment_id
  JOIN investors inv ON inv.id = i.investor_id
  LEFT JOIN financial_accounts fa ON fa.id = p.financial_account_id
  WHERE p.id = $1`;

// Reads the source and applies its rule.
function builder<Row>(sql: string, rule: (row: Row | null, sys: SystemAccounts) => DesiredEntry[]): Builder {
  return async (id, read, sys, since) => {
    const res = await read(sql, [id, since]);
    const row = (res.rows[0] ?? null) as (Row & { is_history: boolean }) | null;
    return { history: row?.is_history === true, entries: rule(row, sys) };
  };
}

const BUILDERS: Record<GlSourceType, Builder> = {
  transaction: builder<TransactionSource>(TRANSACTION_SOURCE_SQL, transactionEntries),
  invoice: builder<InvoiceSource>(INVOICE_SOURCE_SQL, invoiceEntries),
  vendor_invoice: builder<VendorInvoiceSource>(VENDOR_INVOICE_SOURCE_SQL, vendorInvoiceEntries),
  vendor_payment: builder<VendorPaymentSource>(VENDOR_PAYMENT_SOURCE_SQL, vendorPaymentEntries),
  capital_entry: builder<CapitalEntrySource>(CAPITAL_ENTRY_SOURCE_SQL, capitalEntryEntries),
  payout: builder<PayoutSource>(PAYOUT_SOURCE_SQL, payoutEntries),
};

// What one source should post now (lib/gl/history.ts's preview).
export function buildGlSource(key: GlSourceKey, read: GlReader, sys: SystemAccounts, since: string | null): Promise<BuiltSource> {
  const build = BUILDERS[key.type];
  if (!build) throw new Error(`Unknown ledger source type "${key.type}"`);
  return build(key.id, read, sys, since);
}

// The source's entries still in effect: not reversals, and not reversed.
async function liveEntries(client: PoolClient, key: GlSourceKey): Promise<LiveEntry[]> {
  const res = await client.query<{
    id: number;
    source_event: string;
    entry_date: string;
    currency: string;
    account_id: number;
    debit: string;
    credit: string;
    department_id: number | null;
    project_id: number | null;
    team_id: number | null;
  }>(
    `SELECT e.id, e.source_event, e.entry_date, l.currency, l.account_id, l.debit, l.credit,
            l.department_id, l.project_id, l.team_id
     FROM gl_journal_entries e
     JOIN gl_journal_lines l ON l.entry_id = e.id
     WHERE e.source_type = $1 AND e.source_id = $2 AND e.reverses_entry_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM gl_journal_entries r WHERE r.reverses_entry_id = e.id)
     ORDER BY e.id, l.line_no`,
    [key.type, key.id]
  );
  const byId = new Map<number, LiveEntry>();
  for (const r of res.rows) {
    let entry = byId.get(r.id);
    if (!entry) {
      entry = { id: r.id, event: r.source_event, date: r.entry_date, currency: r.currency, lines: [] };
      byId.set(r.id, entry);
    }
    entry.lines.push({
      accountId: r.account_id,
      debit: r.debit,
      credit: r.credit,
      departmentId: r.department_id,
      projectId: r.project_id,
      teamId: r.team_id,
    });
  }
  return [...byId.values()];
}

// Makes one source's journal entries match the source. Throws (GlError for
// something the user can fix) when it can't; nothing is half-done then.
export async function syncGlSource(key: GlSourceKey, actor?: Actor): Promise<{ posted: number; reversed: number }> {
  const builder = BUILDERS[key.type];
  if (!builder) throw new Error(`Unknown ledger source type "${key.type}"`);
  const [sys, marks] = await Promise.all([systemAccounts(), ledgerMarks()]);
  const who: Actor = actor ?? { id: null, username: "system" };
  const today = toMuscatDateInput(new Date());

  return withTransaction(async (client) => {
    // One sync per source at a time: a second waits here, then finds the
    // journal already matching.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), $2)`, [key.type, key.id]);
    const queued = await client.query<{ seq: string }>(
      `SELECT seq::text FROM gl_outbox WHERE source_type = $1 AND source_id = $2`,
      [key.type, key.id]
    );
    const live = await liveEntries(client, key);
    const built = await builder(key.id, (sql, params) => client.query(sql, params), sys, marks.since);
    // History (0.5.47): a record from before automatic posting started stays
    // out of the journal until a Super Admin converts history, so it never
    // joins piecemeal. From then on it posts like any other, and its first
    // entry goes on its own date even in a month closed since: those amounts
    // are already in the closed books.
    let desired: DesiredEntry[] | null = built.entries;
    let firstHistoryPosting = false;
    if (built.history) {
      const everPosted =
        live.length > 0 ||
        (await client.query(`SELECT 1 FROM gl_journal_entries WHERE source_type = $1 AND source_id = $2 LIMIT 1`, [key.type, key.id]))
          .rows.length > 0;
      if (!everPosted && !marks.convertedAt) desired = null;
      firstHistoryPosting = !everPosted;
    }

    let posted = 0;
    let reversed = 0;
    if (desired !== null) {
      const events = new Set([...live.map((e) => e.event), ...desired.map((d) => d.event)]);
      for (const event of events) {
        const have = live.filter((e) => e.event === event);
        const want = desired.find((d) => d.event === event) ?? null;
        if (want && have.length === 1 && sameEntry(have[0], want)) continue;
        for (const old of have) {
          // On the entry's own date, so the month it belongs to is right;
          // today if that month is closed now.
          const date = (await isDateInClosedPeriod(old.date)) && today > old.date ? today : old.date;
          await reverseJournalEntry(
            old.id,
            { date, reason: want ? "its record changed" : "its record was removed or no longer counts", actor: who },
            client
          );
          reversed++;
        }
        if (want) {
          await postJournalEntry(
            {
              date: want.date,
              description: want.description,
              currency: want.currency,
              lines: want.lines,
              source: { type: key.type, id: key.id, event },
              actor: who,
              allowClosedPeriod: firstHistoryPosting,
            },
            client
          );
          posted++;
        }
      }
    }

    // Done: off the queue, unless it changed again while this ran (a newer seq).
    if (queued.rows[0]) {
      await client.query(`DELETE FROM gl_outbox WHERE source_type = $1 AND source_id = $2 AND seq <= $3::bigint`, [
        key.type,
        key.id,
        queued.rows[0].seq,
      ]);
    }
    return { posted, reversed };
  });
}

export async function recordFailure(key: GlSourceKey, err: unknown): Promise<void> {
  let reason: string;
  if (isGlError(err)) {
    reason = err.message;
  } else {
    console.error(`[gl] couldn't post ${key.type} #${key.id}`, err);
    reason = `Couldn't post: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500);
  }
  await query(
    `INSERT INTO gl_outbox (source_type, source_id, seq, attempts, last_error, last_attempt_at)
     VALUES ($1, $2, nextval('gl_outbox_seq'), 1, $3, now())
     ON CONFLICT (source_type, source_id)
     DO UPDATE SET attempts = gl_outbox.attempts + 1, last_error = EXCLUDED.last_error, last_attempt_at = now()`,
    [key.type, key.id, reason]
  );
}

export function isSourceType(value: string): value is GlSourceType {
  return (GL_SOURCE_TYPES as readonly string[]).includes(value);
}

// Syncs the given sources, or (no keys) whatever is queued, oldest first, up
// to `limit`. Each source on its own: one that can't post doesn't stop the
// rest.
export async function processGlOutbox(
  opts: { keys?: GlSourceKey[]; limit?: number; actor?: Actor } = {}
): Promise<{ synced: number; waiting: number }> {
  let keys: GlSourceKey[];
  if (opts.keys) {
    const seen = new Set<string>();
    keys = opts.keys.filter((k) => {
      const id = `${k.type}:${k.id}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  } else {
    // Untried first, then whatever was tried longest ago (0.5.47), so a
    // pile of rows that keep failing can't hold up the rest.
    const res = await query<{ source_type: string; source_id: number }>(
      `SELECT source_type, source_id FROM gl_outbox
       ORDER BY (last_attempt_at IS NOT NULL), last_attempt_at, seq LIMIT $1`,
      [opts.limit ?? 200]
    );
    keys = res.rows.filter((r) => isSourceType(r.source_type)).map((r) => ({ type: r.source_type as GlSourceType, id: r.source_id }));
  }

  let synced = 0;
  let waiting = 0;
  for (const key of keys) {
    try {
      await syncGlSource(key, opts.actor);
      synced++;
    } catch (err) {
      waiting++;
      await recordFailure(key, err);
    }
  }
  return { synced, waiting };
}

// Right after a change: post it now. Never throws, so a posting problem
// never fails the change itself; whatever can't post waits in the list.
export async function postGlChanges(keys: GlSourceKey[], actor?: Actor): Promise<void> {
  if (keys.length === 0) return;
  try {
    await processGlOutbox({ keys, actor });
  } catch (err) {
    console.error("[gl] automatic posting failed", err);
  }
}

// The person behind a request, as the journal records who posted.
export function glActor(session: { uid: number; username: string }): Actor {
  return { id: session.uid, username: session.username };
}

// Runs a change, then posts whatever it queued (0.5.46): the record itself,
// and anything removed or relinked with it by the database (a vendor
// invoice's payments, an investment's payouts, a customer's invoices). The
// queue's position before the change marks what's this change's. Posting
// never fails the change; what can't post waits in the list, and the
// scheduled sweeps pick up anything this misses.
export async function withGlPosting<T>(actor: Actor, change: () => Promise<T>): Promise<T> {
  let mark: string | null = null;
  try {
    const res = await query<{ v: string }>(
      `SELECT (CASE WHEN is_called THEN last_value ELSE last_value - 1 END)::text AS v FROM gl_outbox_seq`
    );
    mark = res.rows[0]?.v ?? null;
  } catch (err) {
    console.error("[gl] couldn't read the posting queue", err);
  }
  const result = await change();
  if (mark !== null) {
    try {
      const queued = await query<{ source_type: string; source_id: number }>(
        `SELECT source_type, source_id FROM gl_outbox WHERE seq > $1::bigint ORDER BY seq LIMIT 500`,
        [mark]
      );
      const keys = queued.rows
        .filter((r) => isSourceType(r.source_type))
        .map((r) => ({ type: r.source_type as GlSourceType, id: r.source_id }));
      await postGlChanges(keys, actor);
    } catch (err) {
      console.error("[gl] automatic posting failed", err);
    }
  }
  return result;
}

// The "Waiting to post" list: sources that were tried and couldn't post.
export type GlWaitingRow = {
  source_type: string;
  source_id: number;
  attempts: number;
  last_error: string;
  last_attempt_at: string;
  queued_at: string;
  // What the source is, while it still exists.
  date: string | null;
  label: string | null;
  amount: string | null;
  currency: string | null;
};

export async function listGlWaiting(): Promise<GlWaitingRow[]> {
  const res = await query<GlWaitingRow>(
    `SELECT o.source_type, o.source_id, o.attempts, o.last_error,
            to_char(o.last_attempt_at AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24:MI') AS last_attempt_at,
            to_char(o.queued_at AT TIME ZONE 'Asia/Muscat', 'YYYY-MM-DD HH24:MI') AS queued_at,
            d.date, d.label, d.amount, d.currency
     FROM gl_outbox o
     LEFT JOIN LATERAL (
       SELECT t.date, NULLIF(COALESCE(NULLIF(t.description, ''), t.category), '') AS label,
              (t.amount + COALESCE(CASE WHEN t.taxable THEN t.vat_amount END, 0))::text AS amount, t.currency
       FROM accounting_transactions t WHERE o.source_type = 'transaction' AND t.id = o.source_id
       UNION ALL
       SELECT i.date, i.invoice_number || ' — ' || c.name,
              ${invoiceTotalSql("i")}::text, i.currency
       FROM issued_invoices i JOIN customers c ON c.id = i.customer_id
       WHERE o.source_type = 'invoice' AND i.id = o.source_id
       UNION ALL
       SELECT vi.invoice_date, po.product_name || ' (PO #' || po.id || ', ' || po.vendor_name || ')', (vi.amount + vi.vat_amount)::text, vi.currency
       FROM vendor_invoices vi JOIN purchase_orders po ON po.id = vi.purchase_order_id
       WHERE o.source_type = 'vendor_invoice' AND vi.id = o.source_id
       UNION ALL
       SELECT p.date, 'Payment to ' || po.vendor_name || ' (PO #' || po.id || ')', p.amount::text, vi.currency
       FROM vendor_payments p JOIN vendor_invoices vi ON vi.id = p.vendor_invoice_id
       JOIN purchase_orders po ON po.id = vi.purchase_order_id
       WHERE o.source_type = 'vendor_payment' AND p.id = o.source_id
       UNION ALL
       SELECT c.date, NULLIF(c.description, ''), c.amount::text, c.currency
       FROM capital_entries c WHERE o.source_type = 'capital_entry' AND c.id = o.source_id
       UNION ALL
       SELECT p.date, 'Payout to ' || inv.name, p.amount::text, p.currency
       FROM investment_payouts p JOIN investments i ON i.id = p.investment_id JOIN investors inv ON inv.id = i.investor_id
       WHERE o.source_type = 'payout' AND p.id = o.source_id
     ) d ON true
     WHERE o.last_error IS NOT NULL
     ORDER BY o.queued_at, o.source_type, o.source_id`
  );
  return res.rows;
}
