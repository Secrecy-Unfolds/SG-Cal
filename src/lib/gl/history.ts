import { query, withTransaction } from "@/lib/db";
import { getBaseCurrency } from "@/lib/settings";
import { getExchangeRateSnapshot } from "@/lib/exchangeRates";
import { resolveHistoricalRate } from "@/lib/currencyDisplay";
import { isDateInClosedPeriod } from "@/lib/periodClosing";
import { insertAuditLog } from "@/lib/auditLog";
import { isGlError, GlError } from "@/lib/gl/errors";
import { thousandths } from "@/lib/moneyPrecision";
import {
  GL_SOURCE_TYPES,
  HISTORY_CONVERTED_KEY,
  buildGlSource,
  isSourceType,
  ledgerMarks,
  processGlOutbox,
  recordFailure,
  syncGlSource,
  systemAccounts,
  type GlReader,
  type GlSourceKey,
  type GlSourceType,
} from "@/lib/gl/postings";
import {
  accountSuitsCategory,
  type CategoryMappingRow,
  type HistoryBatchResult,
  type HistoryPreview,
  type HistoryStatus,
} from "@/lib/gl/historyDisplay";

// Converting history (0.5.47, docs/erp-v6-roadmap.md "F4 build plan", slice
// 3). Records from before automatic posting started (gl_live_postings_v1)
// stay out of the journal until a Super Admin runs the conversion. It posts
// each on its own date with the same rules as everything since
// (lib/gl/postingRules.ts), through the same sync (lib/gl/postings.ts), so
// it's re-runnable: a record already in the journal is never posted twice.
// Old free-text categories reach their accounts through gl_category_map;
// anything unmapped goes to Suspense.

type Actor = { id: number | null; username: string };

const BASE_KEYS_SQL = `
  WITH m AS (SELECT ran_at FROM one_time_migrations WHERE key = 'gl_live_postings_v1')
  SELECT x.type, x.id,
         EXISTS (SELECT 1 FROM gl_journal_entries e WHERE e.source_type = x.type AND e.source_id = x.id) AS posted
  FROM (
    SELECT 'transaction' AS type, t.id FROM accounting_transactions t, m
    WHERE t.created_at < m.ran_at AND (t.decided_at IS NULL OR t.decided_at < m.ran_at)
    UNION ALL
    SELECT 'invoice', i.id FROM issued_invoices i, m WHERE i.created_at < m.ran_at
    UNION ALL
    SELECT 'vendor_invoice', vi.id FROM vendor_invoices vi, m WHERE vi.created_at < m.ran_at
    UNION ALL
    SELECT 'vendor_payment', p.id FROM vendor_payments p JOIN vendor_invoices vi ON vi.id = p.vendor_invoice_id, m
    WHERE p.created_at < m.ran_at OR vi.created_at < m.ran_at
    UNION ALL
    SELECT 'capital_entry', c.id FROM capital_entries c, m WHERE c.created_at < m.ran_at
    UNION ALL
    SELECT 'payout', p.id FROM investment_payouts p JOIN investments i ON i.id = p.investment_id, m
    WHERE p.created_at < m.ran_at OR i.created_at < m.ran_at
  ) x`;

type HistoryKey = GlSourceKey & { posted: boolean };

const rank = (type: GlSourceType) => GL_SOURCE_TYPES.indexOf(type);

// Where a batch stopped, as a string that sorts like the keys do.
function historyCursor(key: GlSourceKey): string {
  return `${rank(key.type)}:${String(key.id).padStart(12, "0")}`;
}

// Every record from before automatic posting started, in a fixed order
// (source type, then id), with whether it has ever been in the journal. The
// same definition of history as lib/gl/postings.ts's source reads.
async function historyKeys(): Promise<HistoryKey[]> {
  const res = await query<{ type: string; id: number; posted: boolean }>(BASE_KEYS_SQL);
  return res.rows
    .filter((r) => isSourceType(r.type))
    .map((r) => ({ type: r.type as GlSourceType, id: r.id, posted: r.posted }))
    .sort((a, b) => rank(a.type) - rank(b.type) || a.id - b.id);
}

export async function historyStatus(): Promise<HistoryStatus> {
  const [marks, keys] = await Promise.all([ledgerMarks(), historyKeys()]);
  return {
    since: marks.since,
    convertedAt: marks.convertedAt,
    records: keys.length,
    inJournal: keys.filter((k) => k.posted).length,
  };
}

// ---- Category mappings ----

// Ledger rows that fall to their category's mapping: no account of their
// own, and none of the rules that come first (payroll, a purchase-order
// expense, a row a customer or vendor invoice posts).
const NEEDS_MAPPING_SQL = `
  SELECT t.type AS kind, lower(btrim(COALESCE(t.category, ''))) AS category_key,
         btrim(COALESCE(t.category, '')) AS category, t.currency, t.amount,
         EXISTS (SELECT 1 FROM gl_journal_entries e WHERE e.source_type = 'transaction' AND e.source_id = t.id
                 AND e.reverses_entry_id IS NULL
                 AND NOT EXISTS (SELECT 1 FROM gl_journal_entries r WHERE r.reverses_entry_id = e.id)) AS in_journal
  FROM accounting_transactions t
  WHERE t.gl_account_id IS NULL AND t.payroll_run_id IS NULL
    AND NOT (t.purchase_order_id IS NOT NULL AND t.type = 'expense')
    AND t.status IN ('approved', 'pending')
    AND NOT EXISTS (SELECT 1 FROM issued_invoices i WHERE i.transaction_id = t.id)
    AND NOT EXISTS (SELECT 1 FROM vendor_invoices v WHERE v.transaction_id = t.id)`;

export async function listCategoryMappings(): Promise<CategoryMappingRow[]> {
  const [groups, maps, learned, named] = await Promise.all([
    query<{ kind: "income" | "expense"; category_key: string; category: string; currency: string; n: number; total: string; in_journal: number }>(
      `SELECT kind, category_key, mode() WITHIN GROUP (ORDER BY category) AS category, currency,
              COUNT(*)::int AS n, SUM(amount)::text AS total, COUNT(*) FILTER (WHERE in_journal)::int AS in_journal
       FROM (${NEEDS_MAPPING_SQL}) s
       GROUP BY kind, category_key, currency`
    ),
    query<{ kind: "income" | "expense"; category_key: string; category: string; gl_account_id: number }>(
      `SELECT kind, category_key, category, gl_account_id FROM gl_category_map`
    ),
    // What rows with the same category were given on the form since.
    query<{ kind: string; category_key: string; gl_account_id: number }>(
      `SELECT DISTINCT ON (type, lower(btrim(category))) type AS kind, lower(btrim(category)) AS category_key, gl_account_id
       FROM accounting_transactions
       WHERE gl_account_id IS NOT NULL AND btrim(COALESCE(category, '')) <> ''
       GROUP BY type, lower(btrim(category)), gl_account_id
       ORDER BY type, lower(btrim(category)), COUNT(*) DESC, gl_account_id`
    ),
    // An account named like the category.
    query<{ id: number; name_key: string; account_type: string }>(
      `SELECT id, lower(btrim(name)) AS name_key, account_type FROM gl_accounts
       WHERE NOT is_group AND is_active AND account_type IN ('income', 'expense')`
    ),
  ]);

  const byKey = new Map<string, CategoryMappingRow>();
  const keyOf = (kind: string, key: string) => `${kind}\u0000${key}`;
  const rowFor = (kind: "income" | "expense", categoryKey: string, category: string) => {
    const k = keyOf(kind, categoryKey);
    let row = byKey.get(k);
    if (!row) {
      row = { kind, category_key: categoryKey, category, records: 0, in_journal: 0, totals: [], gl_account_id: null, suggested_gl_account_id: null };
      byKey.set(k, row);
    }
    return row;
  };
  for (const g of groups.rows) {
    const row = rowFor(g.kind, g.category_key, g.category);
    row.records += g.n;
    row.in_journal += g.in_journal;
    row.totals.push({ currency: g.currency, amount: g.total });
  }
  for (const m of maps.rows) {
    const row = rowFor(m.kind, m.category_key, m.category);
    row.gl_account_id = m.gl_account_id;
  }
  for (const row of byKey.values()) {
    if (row.gl_account_id !== null || row.category_key === "") continue;
    const fromRows = learned.rows.find((l) => l.kind === row.kind && l.category_key === row.category_key);
    const byName = named.rows.find((a) => a.account_type === row.kind && a.name_key === row.category_key);
    row.suggested_gl_account_id = fromRows?.gl_account_id ?? byName?.id ?? null;
    row.totals.sort((a, b) => a.currency.localeCompare(b.currency));
  }
  return [...byKey.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || b.records - a.records || a.category.localeCompare(b.category)
  );
}

export type CategoryMappingChange = { kind: unknown; category: unknown; accountId: unknown };

// Saves mappings (an empty account removes one: those rows go to Suspense),
// then re-posts the approved rows each changed mapping covers, so the
// journal follows. History waits for the conversion as before.
export async function saveCategoryMappings(
  changes: CategoryMappingChange[],
  actor: { id: number; username: string }
): Promise<{ changed: number; reposted: number; waiting: number }> {
  if (!Array.isArray(changes) || changes.length === 0) throw new GlError("Nothing to save.");
  if (changes.length > 500) throw new GlError("Save at most 500 categories at a time.");

  const clean: { kind: "income" | "expense"; key: string; category: string; accountId: number | null }[] = [];
  for (const c of changes) {
    if (c.kind !== "income" && c.kind !== "expense") throw new GlError("A category is income or an expense.");
    const category = typeof c.category === "string" ? c.category.trim() : "";
    if (category.length > 200) throw new GlError("A category can be at most 200 characters.");
    const accountId = c.accountId === null || c.accountId === undefined || c.accountId === "" ? null : c.accountId;
    if (accountId !== null && (typeof accountId !== "number" || !Number.isInteger(accountId) || accountId <= 0)) {
      throw new GlError("Choose a ledger account, or leave it empty for Suspense.");
    }
    clean.push({ kind: c.kind, key: category.toLowerCase(), category, accountId: accountId as number | null });
  }

  const accountIds = [...new Set(clean.map((c) => c.accountId).filter((id): id is number => id !== null))];
  if (accountIds.length > 0) {
    const accounts = await query<{ id: number; code: string; name: string; account_type: string; is_group: boolean; is_active: boolean }>(
      `SELECT id, code, name, account_type, is_group, is_active FROM gl_accounts WHERE id = ANY($1::int[])`,
      [accountIds]
    );
    for (const c of clean) {
      if (c.accountId === null) continue;
      const a = accounts.rows.find((x) => x.id === c.accountId);
      const label = c.category || "(no category)";
      if (!a) throw new GlError(`The account chosen for "${label}" no longer exists. Reload and choose again.`, 409);
      if (a.is_group) throw new GlError(`${a.code} ${a.name} is a group heading. Choose an account under it for "${label}".`);
      if (!a.is_active) throw new GlError(`${a.code} ${a.name} is inactive. Choose another for "${label}".`);
      // Assets, liabilities and equity stay open: an old "expense" may have
      // bought equipment, an old "income" may have been a loan.
      if (!accountSuitsCategory(c.kind, a.account_type)) {
        throw new GlError(
          c.kind === "income"
            ? `"${label}" is income: choose an income account (or an asset, liability or equity one), not an expense account.`
            : `"${label}" is an expense: choose an expense account (or an asset, liability or equity one), not an income account.`
        );
      }
    }
  }

  const { changed, keys, audits } = await withTransaction(async (client) => {
    let changed = 0;
    const keys: GlSourceKey[] = [];
    const audits: Parameters<typeof insertAuditLog>[0][] = [];
    for (const c of clean) {
      const before = await client.query<{ id: number; gl_account_id: number }>(
        `SELECT id, gl_account_id FROM gl_category_map WHERE kind = $1 AND category_key = $2 FOR UPDATE`,
        [c.kind, c.key]
      );
      const old = before.rows[0] ?? null;
      if ((old?.gl_account_id ?? null) === c.accountId) continue;
      let id: number;
      if (c.accountId === null) {
        id = old!.id;
        await client.query(`DELETE FROM gl_category_map WHERE id = $1`, [id]);
      } else {
        const res = await client.query<{ id: number }>(
          `INSERT INTO gl_category_map (kind, category_key, category, gl_account_id, updated_by)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (kind, category_key)
           DO UPDATE SET gl_account_id = EXCLUDED.gl_account_id, category = EXCLUDED.category,
                         updated_by = EXCLUDED.updated_by, updated_at = now()
           RETURNING id`,
          [c.kind, c.key, c.category, c.accountId, actor.id]
        );
        id = res.rows[0].id;
      }
      changed++;
      audits.push({
        entityType: "gl_category_map",
        entityId: id,
        field: `${c.kind}: ${c.category || "(no category)"}`,
        oldValue: old ? `account #${old.gl_account_id}` : null,
        newValue: c.accountId === null ? null : `account #${c.accountId}`,
        actorId: actor.id,
        actorUsername: actor.username,
      });
      // The rows it covers post again (in the queue, with this change).
      const rows = await client.query<{ id: number }>(
        `SELECT t.id, gl_queue_source('transaction', t.id)
         FROM accounting_transactions t
         WHERE t.gl_account_id IS NULL AND t.status = 'approved' AND t.type = $1
           AND lower(btrim(COALESCE(t.category, ''))) = $2`,
        [c.kind, c.key]
      );
      for (const r of rows.rows) keys.push({ type: "transaction", id: r.id });
    }
    return { changed, keys, audits };
  });
  for (const a of audits) await insertAuditLog(a);

  // Re-post now; anything past the first few hundred, or that can't post,
  // is left to the waiting list and the scheduled sweeps.
  const result = keys.length > 0 ? await processGlOutbox({ keys: keys.slice(0, 300), actor }) : { synced: 0, waiting: 0 };
  return { changed, reposted: result.synced, waiting: result.waiting };
}

// ---- The preview ----

async function inChunks<T>(items: T[], size: number, run: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(run));
  }
}

// What converting would post now, without posting: per source type, the
// totals per account, what would go to Suspense, and what would have to
// wait (no exchange rate for the month).
export async function previewHistoryConversion(): Promise<HistoryPreview> {
  const [marks, keys, sys, base, snapshot] = await Promise.all([
    ledgerMarks(),
    historyKeys(),
    systemAccounts(),
    getBaseCurrency(),
    getExchangeRateSnapshot(),
  ]);
  const read: GlReader = (sql, params) => query(sql, params as unknown[]);

  const bySource = new Map<GlSourceType, HistoryPreview["bySource"][number]>();
  for (const type of GL_SOURCE_TYPES) {
    bySource.set(type, { type, records: 0, inJournal: 0, toPost: 0, nothing: 0, entries: 0 });
  }
  const totals = new Map<string, { accountId: number; currency: string; debit: number; credit: number }>();
  const suspense: HistoryPreview["suspense"] = [];
  const missingRates = new Map<string, { currency: string; month: string; entries: number }>();
  const problems: HistoryPreview["problems"] = [];
  const closedCache = new Map<string, Promise<boolean>>();
  let inClosedPeriods = 0;
  let entries = 0;

  const pending = keys.filter((k) => {
    const s = bySource.get(k.type)!;
    s.records++;
    if (k.posted) s.inJournal++;
    return !k.posted;
  });

  await inChunks(pending, 4, async (key) => {
    const s = bySource.get(key.type)!;
    let built;
    try {
      built = await buildGlSource(key, read, sys, marks.since);
    } catch (err) {
      if (!isGlError(err)) console.error(`[gl] history preview: ${key.type} #${key.id}`, err);
      problems.push({ type: key.type, id: key.id, error: isGlError(err) ? err.message : "Couldn't read this record." });
      return;
    }
    if (built.entries.length === 0) {
      s.nothing++;
      return;
    }
    s.toPost++;
    s.entries += built.entries.length;
    for (const e of built.entries) {
      entries++;
      if (e.currency !== base && !(resolveHistoricalRate(e.currency, e.date, snapshot) ?? 0)) {
        const month = e.date.slice(0, 7);
        const k = `${e.currency}|${month}`;
        const m = missingRates.get(k) ?? { currency: e.currency, month, entries: 0 };
        m.entries++;
        missingRates.set(k, m);
      }
      if (!closedCache.has(e.date)) closedCache.set(e.date, isDateInClosedPeriod(e.date));
      if (await closedCache.get(e.date)) inClosedPeriods++;
      for (const l of e.lines) {
        const k = `${l.accountId}|${e.currency}`;
        const t = totals.get(k) ?? { accountId: l.accountId, currency: e.currency, debit: 0, credit: 0 };
        t.debit += thousandths(l.debit);
        t.credit += thousandths(l.credit);
        totals.set(k, t);
        if (l.accountId === sys.suspense) {
          suspense.push({
            type: key.type,
            id: key.id,
            date: e.date,
            description: e.description,
            note: l.description ?? "",
            currency: e.currency,
            amount: ((thousandths(l.debit) + thousandths(l.credit)) / 1000).toFixed(3),
          });
        }
      }
    }
  });

  const accountIds = [...new Set([...totals.values()].map((t) => t.accountId))];
  const accounts = accountIds.length
    ? (
        await query<{ id: number; code: string; name: string; account_type: string }>(
          `SELECT id, code, name, account_type FROM gl_accounts WHERE id = ANY($1::int[])`,
          [accountIds]
        )
      ).rows
    : [];
  const byAccount = [...totals.values()]
    .map((t) => {
      const a = accounts.find((x) => x.id === t.accountId);
      return {
        accountId: t.accountId,
        code: a?.code ?? "?",
        name: a?.name ?? "(missing account)",
        accountType: a?.account_type ?? "",
        currency: t.currency,
        debit: (t.debit / 1000).toFixed(3),
        credit: (t.credit / 1000).toFixed(3),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code) || a.currency.localeCompare(b.currency));

  suspense.sort((a, b) => a.date.localeCompare(b.date) || rank(a.type as GlSourceType) - rank(b.type as GlSourceType) || a.id - b.id);
  return {
    since: marks.since,
    convertedAt: marks.convertedAt,
    baseCurrency: base,
    bySource: [...bySource.values()],
    entries,
    byAccount,
    suspenseCount: suspense.length,
    suspense: suspense.slice(0, 200),
    missingRates: [...missingRates.values()].sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency)),
    inClosedPeriods,
    problems: problems.slice(0, 100),
  };
}

// ---- The run ----

// Converts the next batch of history after `after` (a cursor from the last
// batch; null starts over). The first run sets the mark that lets history
// into the journal. Each record syncs on its own: one that can't post goes
// to the waiting list with its reason, and the rest carry on. Batches keep
// each request well inside the function time limit; the page asks for the
// next until there's none.
export async function runHistoryBatch(opts: { after: string | null; limit?: number; actor: Actor }): Promise<HistoryBatchResult> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  await query(`INSERT INTO one_time_migrations (key) VALUES ($1) ON CONFLICT (key) DO NOTHING`, [HISTORY_CONVERTED_KEY]);

  const keys = (await historyKeys()).filter((k) => !k.posted);
  const start = opts.after === null ? 0 : keys.findIndex((k) => historyCursor(k) > opts.after!);
  const batch = start < 0 ? [] : keys.slice(start, start + limit);

  let posted = 0;
  let waiting = 0;
  let unchanged = 0;
  const errors: HistoryBatchResult["errors"] = [];
  for (const key of batch) {
    try {
      const res = await syncGlSource(key, opts.actor);
      posted += res.posted;
      if (res.posted === 0) unchanged++;
    } catch (err) {
      waiting++;
      await recordFailure(key, err);
      if (errors.length < 20) errors.push({ type: key.type, id: key.id, error: isGlError(err) ? err.message : "Couldn't post it." });
    }
  }
  const last = batch[batch.length - 1];
  const after = start < 0 ? keys.length : start + batch.length;
  return {
    processed: batch.length,
    posted,
    nothing: unchanged,
    waiting,
    errors,
    next: last && after < keys.length ? historyCursor(last) : null,
    left: Math.max(0, keys.length - after),
  };
}
