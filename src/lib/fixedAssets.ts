import { query, runInTransaction } from "@/lib/db";
import { toMuscatDateInput } from "@/lib/time";
import { GlError } from "@/lib/gl/errors";
import { postJournalEntry } from "@/lib/gl/journal";
import { systemAccounts } from "@/lib/gl/postings";
import {
  accumulatedDepreciationTh,
  fixedAssetStatus,
  isEquipmentAccount,
  openingLines,
  dueMonthEnds,
  previousMonthEnd,
  type FixedAssetRow,
} from "@/lib/fixedAssetsDisplay";

// Fixed assets in the books (A7: depreciation; the user's answers
// 2026-12-06, "1 1 1 1"), server side.
// - 0.5.84 (part 1): the equipment account check.
// - 0.5.85 (part 2): the assets with what the books hold for each, starting
//   depreciation (the opening entry for assets already owned), and bringing
//   a later asset into the books on its own.

// Why `id` can't hold a depreciating asset's cost, or null when it can.
export async function equipmentAccountError(id: number): Promise<string | null> {
  const res = await query<{ code: string; name: string; account_type: string; is_group: boolean; is_active: boolean; system_key: string | null }>(
    `SELECT code, name, account_type, is_group, is_active, system_key FROM gl_accounts WHERE id = $1`,
    [id]
  );
  const a = res.rows[0];
  if (!a) return "That ledger account no longer exists. Choose another.";
  return isEquipmentAccount(a) ? null : `${a.code} ${a.name} isn't an equipment account (an active account under 1600 or 1700).`;
}

const SINCE_KEY = "depreciation_since";

// The month-end the opening was posted as at; depreciation runs for every
// month-end after it. Null until depreciation is started.
export async function depreciationSince(): Promise<string | null> {
  const res = await query<{ value: string }>(`SELECT value FROM app_settings WHERE key = $1`, [SINCE_KEY]);
  return res.rows[0]?.value ?? null;
}

type AssetDbRow = {
  id: number;
  name: string;
  currency: string;
  purchase_cost: string | null;
  purchase_date: string | null;
  useful_life_months: number | null;
  gl_account_id: number | null;
  gl_account_label: string | null;
  purchase_order_id: number | null;
  department_id: number | null;
  project_id: number | null;
  team_id: number | null;
  purchase_in_ledger: boolean;
  opening_date: string | null;
  opening_cost: string | null;
  opening_depreciation: string | null;
  depreciation_in_books: string;
};

// Every depreciating inventory item. Its purchase is "in the ledger" when a
// live entry from its purchase order (the received-order ledger row or a
// vendor invoice) posts to its equipment account (part 1).
const ASSETS_SQL = `
  SELECT i.id, i.name, i.currency, i.purchase_cost::text, i.purchase_date::text, i.useful_life_months,
         i.gl_account_id, CASE WHEN ga.id IS NULL THEN NULL ELSE ga.code || ' ' || ga.name END AS gl_account_label,
         i.purchase_order_id, i.department_id, i.project_id, i.team_id,
         (i.purchase_order_id IS NOT NULL AND i.gl_account_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM gl_journal_entries e JOIN gl_journal_lines l ON l.entry_id = e.id
            WHERE l.account_id = i.gl_account_id
              AND e.reverses_entry_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM gl_journal_entries r WHERE r.reverses_entry_id = e.id)
              AND ((e.source_type = 'transaction' AND e.source_id IN (SELECT t.id FROM accounting_transactions t WHERE t.purchase_order_id = i.purchase_order_id))
                OR (e.source_type = 'vendor_invoice' AND e.source_id IN (SELECT v.id FROM vendor_invoices v WHERE v.purchase_order_id = i.purchase_order_id))))) AS purchase_in_ledger,
         o.period_end::text AS opening_date, o.cost::text AS opening_cost, o.depreciation::text AS opening_depreciation,
         COALESCE((SELECT SUM(b.depreciation) FROM asset_book_entries b WHERE b.inventory_item_id = i.id), 0)::text AS depreciation_in_books
  FROM inventory_items i
  LEFT JOIN gl_accounts ga ON ga.id = i.gl_account_id
  LEFT JOIN asset_book_entries o ON o.inventory_item_id = i.id AND o.kind = 'opening'
  WHERE i.asset_type = 'depreciating'`;

const th = (v: string | null) => (v === null ? 0 : Math.round(parseFloat(v) * 1000));

function toAsset(r: AssetDbRow, asOf: string): FixedAssetRow {
  const cost = r.purchase_cost === null ? null : parseFloat(r.purchase_cost);
  const status = fixedAssetStatus({
    accountId: r.gl_account_id,
    cost,
    purchaseDate: r.purchase_date,
    lifeMonths: r.useful_life_months,
    purchaseInLedger: r.purchase_in_ledger,
    hasOpening: r.opening_date !== null,
  });
  return {
    id: r.id,
    name: r.name,
    currency: r.currency,
    cost,
    purchaseDate: r.purchase_date,
    lifeMonths: r.useful_life_months,
    accountId: r.gl_account_id,
    accountLabel: r.gl_account_label,
    purchaseOrderId: r.purchase_order_id,
    purchaseInLedger: r.purchase_in_ledger,
    opening: r.opening_date
      ? { date: r.opening_date, cost: th(r.opening_cost) / 1000, depreciation: th(r.opening_depreciation) / 1000 }
      : null,
    depreciationInBooks: th(r.depreciation_in_books) / 1000,
    depreciationToDate:
      cost && r.purchase_date && r.useful_life_months
        ? accumulatedDepreciationTh(Math.round(cost * 1000), r.purchase_date, r.useful_life_months, asOf) / 1000
        : 0,
    status,
  };
}

export async function loadAssets(asOf: string, where = "", params: unknown[] = []): Promise<(FixedAssetRow & { tags: { departmentId: number | null; projectId: number | null; teamId: number | null } })[]> {
  const res = await query<AssetDbRow>(`${ASSETS_SQL} ${where} ORDER BY i.name, i.id`, params);
  return res.rows.map((r) => ({ ...toAsset(r, asOf), tags: { departmentId: r.department_id, projectId: r.project_id, teamId: r.team_id } }));
}

export type FixedAssetsView = {
  since: string | null;
  today: string;
  assets: FixedAssetRow[];
  // 0.5.86: the month-ends dealt with, newest first, and how many are due.
  runs: DepreciationRunRow[];
  due: number;
  // Before the start: what the opening would post, as at the suggested
  // month-end.
  suggestedStart: string;
};

export async function fixedAssetsView(): Promise<FixedAssetsView> {
  const today = toMuscatDateInput(new Date());
  const since = await depreciationSince();
  const [assets, runs] = await Promise.all([loadAssets(today), listDepreciationRuns()]);
  const doneSet = new Set(runs.map((r) => r.period_end));
  const due = since ? dueMonthEnds(since, today).filter((e) => !doneSet.has(e)).length : 0;
  return { since, today, assets: assets.map(({ tags: _tags, ...a }) => a), runs, due, suggestedStart: previousMonthEnd(today) };
}

// Posts the opening for `assets` as at `date`, one entry per currency, and
// records each asset's opening row. Inside the caller's transaction.
async function postOpening(
  assets: Awaited<ReturnType<typeof loadAssets>>,
  date: string,
  actor: { id: number; username: string },
  description: string
): Promise<number[]> {
  const sys = await systemAccounts();
  if (!sys.accumulated_depreciation || !sys.retained_earnings) throw new GlError("The chart has no Accumulated depreciation or Retained earnings account.", 409);
  const accounts = { accumulated: sys.accumulated_depreciation, retained: sys.retained_earnings };
  const byCurrency = new Map<string, { asset: (typeof assets)[number]; built: ReturnType<typeof openingLines> }[]>();
  for (const a of assets) {
    if (a.status === "no_account" || a.status === "incomplete" || a.opening || !a.purchaseDate || a.purchaseDate > date) continue;
    const built = openingLines(
      { accountId: a.accountId!, costTh: Math.round(a.cost! * 1000), purchaseDate: a.purchaseDate, lifeMonths: a.lifeMonths!, purchaseInLedger: a.purchaseInLedger },
      date,
      accounts
    );
    const list = byCurrency.get(a.currency) ?? [];
    list.push({ asset: a, built });
    byCurrency.set(a.currency, list);
  }
  const entryIds: number[] = [];
  for (const [currency, list] of byCurrency) {
    const lines = list.flatMap(({ asset, built }) =>
      built.lines.map((l) => ({
        accountId: l.accountId,
        description: asset.name,
        debit: l.debitTh / 1000,
        credit: l.creditTh / 1000,
        departmentId: asset.tags.departmentId,
        projectId: asset.tags.projectId,
        teamId: asset.tags.teamId,
      }))
    );
    const entryId =
      lines.length > 0
        ? await postJournalEntry({ date, description, currency, lines, source: { type: "asset_opening", event: "opening" }, actor })
        : null;
    if (entryId) entryIds.push(entryId);
    for (const { asset, built } of list) {
      await query(
        `INSERT INTO asset_book_entries (inventory_item_id, kind, period_end, currency, cost, depreciation, entry_id)
         VALUES ($1, 'opening', $2, $3, $4, $5, $6)`,
        [asset.id, date, currency, built.costTh / 1000, built.depreciationTh / 1000, entryId]
      );
    }
  }
  return entryIds;
}

const LOCK_SQL = `SELECT pg_advisory_xact_lock(hashtext('fixed_assets'))`;

// Starts depreciation (Super Admin): the opening for every asset bought by
// `date` (a month-end), and the monthly job runs for each month-end after it.
export async function startDepreciation(date: string, actor: { id: number; username: string }): Promise<{ entryIds: number[]; assets: number }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || previousMonthEnd(nextDay(date)) !== date) throw new GlError("Choose the last day of a month.");
  const today = toMuscatDateInput(new Date());
  if (date >= today) throw new GlError("Choose a month that has ended.");
  return runInTransaction(async () => {
    await query(LOCK_SQL);
    if (await depreciationSince()) throw new GlError("Depreciation has already been started.", 409);
    const assets = await loadAssets(date);
    const eligible = assets.filter((a) => a.status !== "no_account" && a.status !== "incomplete" && a.purchaseDate !== null && a.purchaseDate <= date);
    const entryIds = await postOpening(eligible, date, actor, `Fixed assets opening, as at ${date}: cost and depreciation used up`);
    await query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [SINCE_KEY, date]
    );
    return { result: { entryIds, assets: eligible.length }, commit: true };
  });
}

// Brings one asset into the books after the start (an asset that was given
// to the company, or bought without a purchase order): its cost against
// Retained earnings, as at the last month-end (or the start, if later).
export async function bringIntoBooks(itemId: number, actor: { id: number; username: string }): Promise<number[]> {
  return runInTransaction(async () => {
    await query(LOCK_SQL);
    const since = await depreciationSince();
    if (!since) throw new GlError("Start depreciation first: the opening brings in every asset at once.", 409);
    const today = toMuscatDateInput(new Date());
    const last = previousMonthEnd(today);
    const date = last > since ? last : since;
    const [asset] = await loadAssets(date, "AND i.id = $1", [itemId]);
    if (!asset) throw new GlError("That asset no longer exists, or isn't a depreciating one.", 404);
    if (asset.status === "in_books") throw new GlError("It's already in the books.", 409);
    if (asset.status !== "not_in_books") throw new GlError("Give it an equipment account, a cost, a purchase date and a useful life first.");
    if (!asset.purchaseDate || asset.purchaseDate > date) throw new GlError(`It was bought after ${date}; it can be brought in after this month ends.`);
    const entryIds = await postOpening([asset], date, actor, `${asset.name} brought into the books, as at ${date}`);
    return { result: entryIds, commit: true };
  });
}

function nextDay(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

// ---- Monthly depreciation (0.5.86, A7 part 3) ----

export type DepreciationRunRow = { period_end: string; status: "posted" | "nothing" | "skipped_closed"; note: string; run_at: Date };

export async function listDepreciationRuns(): Promise<DepreciationRunRow[]> {
  const res = await query<DepreciationRunRow>(`SELECT period_end::text, status, note, run_at FROM depreciation_runs ORDER BY period_end DESC LIMIT 24`);
  return res.rows;
}

// Posts one month-end's depreciation: for each asset in the books, the
// schedule's total to that day less what the books already hold (so a
// change to cost or life catches up), one entry per currency, debiting
// Depreciation (with the asset's cost-center tags) and crediting
// Accumulated depreciation. A month inside a closed period is skipped and
// noted; the next month catches up.
async function runMonth(periodEnd: string, actor: { id: number | null; username: string }): Promise<DepreciationRunRow["status"]> {
  return runInTransaction(async () => {
    await query(LOCK_SQL);
    const done = await query(`SELECT 1 FROM depreciation_runs WHERE period_end = $1`, [periodEnd]);
    if (done.rows.length > 0) return { result: "nothing" as const, commit: false };
    const closed = await query(
      `SELECT label FROM closed_periods WHERE reopened_at IS NULL AND period_start <= $1 AND period_end >= $1 LIMIT 1`,
      [periodEnd]
    );
    if (closed.rows[0]) {
      await query(`INSERT INTO depreciation_runs (period_end, status, note) VALUES ($1, 'skipped_closed', $2)`, [
        periodEnd,
        `Inside the closed period "${closed.rows[0].label}"; the next month catches up.`,
      ]);
      return { result: "skipped_closed" as const, commit: true };
    }
    const sys = await systemAccounts();
    if (!sys.depreciation || !sys.accumulated_depreciation) throw new GlError("The chart has no Depreciation or Accumulated depreciation account.", 409);
    const assets = (await loadAssets(periodEnd)).filter((a) => a.status === "in_books" && a.purchaseDate && a.purchaseDate <= periodEnd);
    const byCurrency = new Map<string, { asset: (typeof assets)[number]; th: number }[]>();
    for (const a of assets) {
      const target = accumulatedDepreciationTh(Math.round(a.cost! * 1000), a.purchaseDate!, a.lifeMonths!, periodEnd);
      const amount = target - Math.round(a.depreciationInBooks * 1000);
      if (amount === 0) continue;
      const list = byCurrency.get(a.currency) ?? [];
      list.push({ asset: a, th: amount });
      byCurrency.set(a.currency, list);
    }
    const month = periodEnd.slice(0, 7);
    for (const [currency, list] of byCurrency) {
      const lines = list.flatMap(({ asset, th }) => {
        const tags = { departmentId: asset.tags.departmentId, projectId: asset.tags.projectId, teamId: asset.tags.teamId };
        const amt = Math.abs(th) / 1000;
        return th > 0
          ? [
              { accountId: sys.depreciation!, description: asset.name, debit: amt, credit: 0, ...tags },
              { accountId: sys.accumulated_depreciation!, description: asset.name, debit: 0, credit: amt, ...tags },
            ]
          : [
              { accountId: sys.accumulated_depreciation!, description: `${asset.name} (correction)`, debit: amt, credit: 0, ...tags },
              { accountId: sys.depreciation!, description: `${asset.name} (correction)`, debit: 0, credit: amt, ...tags },
            ];
      });
      const entryId = await postJournalEntry({
        date: periodEnd,
        description: `Depreciation for ${month}`,
        currency,
        lines,
        source: { type: "depreciation", event: periodEnd },
        actor,
      });
      for (const { asset, th } of list) {
        await query(
          `INSERT INTO asset_book_entries (inventory_item_id, kind, period_end, currency, depreciation, entry_id) VALUES ($1, 'depreciation', $2, $3, $4, $5)`,
          [asset.id, periodEnd, currency, th / 1000, entryId]
        );
      }
    }
    const status = byCurrency.size > 0 ? "posted" : "nothing";
    await query(`INSERT INTO depreciation_runs (period_end, status) VALUES ($1, $2)`, [periodEnd, status]);
    return { result: status as DepreciationRunRow["status"], commit: true };
  });
}

// Every month-end that's due, oldest first (the nightly job, and the Super
// Admin's "Post due depreciation now"). Stops at the first that fails, so
// the months stay in order; it's tried again next time.
export async function runDueDepreciation(actor: { id: number | null; username: string }): Promise<{ periodEnd: string; status: string }[]> {
  const since = await depreciationSince();
  if (!since) return [];
  const done = new Set((await query<{ period_end: string }>(`SELECT period_end::text FROM depreciation_runs`)).rows.map((r) => r.period_end));
  const out: { periodEnd: string; status: string }[] = [];
  for (const periodEnd of dueMonthEnds(since, toMuscatDateInput(new Date()))) {
    if (done.has(periodEnd)) continue;
    out.push({ periodEnd, status: await runMonth(periodEnd, actor) });
  }
  return out;
}
