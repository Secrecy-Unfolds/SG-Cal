"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "framer-motion";
import BusyLabel from "@/components/hud/BusyLabel";
import ConfirmModal from "@/components/ConfirmModal";
import { sourceLabel, sourceRef, type GlAccountRow } from "@/lib/gl/glDisplay";
import {
  accountSuitsCategory,
  formatTotals,
  type CategoryMappingRow,
  type HistoryBatchResult,
  type HistoryPreview,
  type HistoryStatus,
} from "@/lib/gl/historyDisplay";
import type { GlWaitingRow } from "@/lib/gl/postings";
import { currencyDecimals } from "@/lib/moneyPrecision";

// General Ledger → Convert history (0.5.47, docs/erp-v6-roadmap.md "F4
// build plan", slice 3). Records from before automatic posting started join
// the journal here, each on its own date:
// 1. map the old free-text categories to accounts (unmapped: Suspense);
// 2. preview what would post;
// 3. convert, in batches. Re-running never posts a record twice.

const TYPE_ORDER = ["expense", "income", "asset", "liability", "equity"];
const TYPE_LABELS: Record<string, string> = {
  income: "Income accounts",
  expense: "Expense accounts",
  asset: "Asset accounts",
  liability: "Liability accounts",
  equity: "Equity accounts",
};
const rowKey = (r: { kind: string; category_key: string }) => `${r.kind}\u0000${r.category_key}`;
const cellClass = "px-4 py-2";
const headClass = "text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 text-left";
const panelClass = "bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl overflow-x-auto";
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

function money(value: string, currency: string, base: string): string {
  const n = parseFloat(value);
  if (!Number.isFinite(n) || n === 0) return "";
  // 0.5.59: each currency's own decimals (the base, the rial, has 3).
  const digits = currency === base ? 3 : currencyDecimals(currency);
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export default function ConvertHistoryClient({
  accounts,
  initialStatus,
  initialMappings,
  baseCurrency,
  isSuperAdmin,
  onWaitingChange,
}: {
  accounts: GlAccountRow[];
  initialStatus: HistoryStatus;
  initialMappings: CategoryMappingRow[];
  baseCurrency: string;
  isSuperAdmin: boolean;
  onWaitingChange: (rows: GlWaitingRow[]) => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [mappings, setMappings] = useState(initialMappings);
  // The account chosen per category: saved, else the suggestion.
  const [choice, setChoice] = useState<Record<string, number | null>>(() => choicesFrom(initialMappings));
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<HistoryPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; posted: number; nothing: number; waiting: number; left: number; done: boolean } | null>(null);
  const [runErrors, setRunErrors] = useState<HistoryBatchResult["errors"]>([]);
  const [error, setError] = useState<string | null>(null);

  const postable = useMemo(() => accounts.filter((a) => !a.is_group && a.is_active), [accounts]);
  const accountName = (id: number | null) => {
    const a = id === null ? null : accounts.find((x) => x.id === id);
    return a ? `${a.code} ${a.name}` : "Suspense";
  };

  const changes = mappings.filter((m) => (choice[rowKey(m)] ?? null) !== m.gl_account_id);

  async function saveMappings() {
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/gl/category-map", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          changes: changes.map((m) => ({ kind: m.kind, category: m.category, accountId: choice[rowKey(m)] ?? null })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Couldn't save the categories");
        return;
      }
      const rows = body.rows as CategoryMappingRow[];
      setMappings(rows);
      setChoice(choicesFrom(rows));
      setPreview(null);
      setSaveMessage(
        `Saved ${body.changed} ${body.changed === 1 ? "category" : "categories"}.` +
          (body.reposted > 0 ? ` ${body.reposted} posted rows moved to their new accounts.` : "") +
          (body.waiting > 0 ? ` ${body.waiting} couldn't move yet: see Waiting to post.` : "")
      );
      if (body.reposted > 0 || body.waiting > 0) await refreshWaiting();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function loadPreview() {
    setPreviewing(true);
    setError(null);
    try {
      const res = await fetch("/api/gl/history/preview");
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Couldn't preview the conversion");
        return;
      }
      setPreview(body as HistoryPreview);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setPreviewing(false);
    }
  }

  async function refreshWaiting() {
    try {
      const res = await fetch("/api/gl/waiting");
      const body = await res.json().catch(() => ({}));
      if (res.ok) onWaitingChange(body.rows as GlWaitingRow[]);
    } catch {
      // The tab's own count stays as it was; the list reloads with the page.
    }
  }

  async function convert() {
    setConfirming(false);
    setRunning(true);
    setError(null);
    setRunErrors([]);
    const total = { processed: 0, posted: 0, nothing: 0, waiting: 0, left: 0, done: false };
    setProgress({ ...total });
    let after: string | null = null;
    try {
      for (;;) {
        const res: Response = await fetch("/api/gl/history/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ after }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(body.error ?? "The conversion stopped. What's posted stays posted; run it again to carry on.");
          break;
        }
        const batch = body as HistoryBatchResult & { status: HistoryStatus };
        total.processed += batch.processed;
        total.posted += batch.posted;
        total.nothing += batch.nothing;
        total.waiting += batch.waiting;
        total.left = batch.left;
        setStatus(batch.status);
        setRunErrors((prev) => [...prev, ...batch.errors].slice(0, 50));
        if (batch.next === null) {
          total.done = true;
          setProgress({ ...total });
          break;
        }
        setProgress({ ...total });
        after = batch.next;
      }
    } catch {
      setError("Network error. What's posted stays posted; run it again to carry on.");
    } finally {
      setRunning(false);
      setPreview(null);
      await refreshWaiting();
      router.refresh();
    }
  }

  const converted = status.convertedAt !== null;
  const left = status.records - status.inJournal;

  return (
    <div className="space-y-8">
      <div className="text-xs text-black/50 dark:text-white/50 max-w-3xl space-y-2">
        <p>
          Records from before automatic posting started
          {status.since ? ` (${status.since.slice(0, 10)})` : ""} join the journal here, each on its own date and by the
          same rules as everything since. Customer invoices count when sent, so an old month&rsquo;s profit can differ
          from what the old statements showed. Months closed since get these entries too: the amounts are already in
          those books. Running it again never posts the same record twice.
        </p>
        <p className="text-sm text-ink dark:text-neutral-100">
          {status.records === 0
            ? "There are no records from before automatic posting started."
            : `${status.records} ${status.records === 1 ? "record" : "records"} from before then; ${status.inJournal} in the journal${
                converted ? `. Converting started ${status.convertedAt!.slice(0, 10)}.` : ". Not converted yet."
              }`}
        </p>
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {/* 1. Categories */}
      <section>
        <h3 className="text-sm font-semibold mb-1">1. Where old categories go</h3>
        <p className="text-xs text-black/50 dark:text-white/50 mb-3 max-w-3xl">
          Ledger rows saved without a ledger account, by their category. Choose an account for each; leave one on
          Suspense to decide later. Suggestions are filled in from rows saved since, or from an account with the same
          name: check them, then save. A saved choice also moves rows already posted to Suspense, and covers rows
          saved later without an account.
        </p>
        {mappings.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">Every ledger row has an account. Nothing to map.</p>
        ) : (
          <>
            <div className={panelClass}>
              <table className="w-full text-sm">
                <thead>
                  <tr className={headClass}>
                    <th className={`${cellClass} font-normal`}>Category</th>
                    <th className={`${cellClass} font-normal text-right`}>Rows</th>
                    <th className={`${cellClass} font-normal text-right`}>Amount</th>
                    <th className={`${cellClass} font-normal`}>Posts to</th>
                  </tr>
                </thead>
                <tbody>
                  {mappings.map((m) => {
                    const k = rowKey(m);
                    const value = choice[k] ?? null;
                    const suggested = m.gl_account_id === null && value !== null && value === m.suggested_gl_account_id;
                    return (
                      <tr key={k} className="border-t border-black/5 dark:border-white/10 align-top">
                        <td className={cellClass}>
                          <div className="font-medium">{m.category || "(no category)"}</div>
                          <div className="text-xs text-black/50 dark:text-white/50">{m.kind === "income" ? "Income" : "Expense"}</div>
                        </td>
                        <td className={`${cellClass} text-right whitespace-nowrap`}>
                          {m.records}
                          {m.in_journal > 0 && (
                            <div className="text-xs text-black/50 dark:text-white/50">{m.in_journal} posted</div>
                          )}
                        </td>
                        <td className={`${cellClass} text-right whitespace-nowrap`}>{formatTotals(m.totals, baseCurrency)}</td>
                        <td className={cellClass}>
                          <select
                            value={value ?? ""}
                            disabled={!isSuperAdmin || saving || running}
                            onChange={(e) => setChoice((c) => ({ ...c, [k]: e.target.value ? Number(e.target.value) : null }))}
                            aria-label={`Account for ${m.category || "no category"}`}
                            className="w-full min-w-[14rem] rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-1.5 text-sm disabled:opacity-60"
                          >
                            <option value="" className={optionClass}>
                              Suspense (decide later)
                            </option>
                            {TYPE_ORDER.filter((t) => accountSuitsCategory(m.kind, t))
                              .sort((a, b) => (a === m.kind ? -1 : b === m.kind ? 1 : 0))
                              .map((t) => {
                                const inType = postable.filter((a) => a.account_type === t);
                                return inType.length === 0 ? null : (
                                  <optgroup key={t} label={TYPE_LABELS[t]} className={optionClass}>
                                    {inType.map((a) => (
                                      <option key={a.id} value={a.id} className={optionClass}>
                                        {a.code} {a.name}
                                      </option>
                                    ))}
                                  </optgroup>
                                );
                              })}
                            {value !== null && !postable.some((a) => a.id === value) && (
                              <option value={value} className={optionClass}>
                                {accountName(value)} (inactive)
                              </option>
                            )}
                          </select>
                          {suggested && <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">Suggested, not saved yet</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {isSuperAdmin && (
              <div className="flex flex-wrap items-center gap-3 mt-3">
                <span className="btn-glow inline-block">
                  <button
                    type="button"
                    onClick={saveMappings}
                    disabled={saving || running || changes.length === 0}
                    className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    <BusyLabel busy={saving} label="Saving…">
                      {changes.length === 0 ? "Categories saved" : `Save ${changes.length} ${changes.length === 1 ? "category" : "categories"}`}
                    </BusyLabel>
                  </button>
                </span>
                {saveMessage && <span className="text-sm text-green-700 dark:text-green-400">{saveMessage}</span>}
              </div>
            )}
          </>
        )}
      </section>

      {/* 2. Preview */}
      <section>
        <h3 className="text-sm font-semibold mb-1">2. Preview</h3>
        <p className="text-xs text-black/50 dark:text-white/50 mb-3 max-w-3xl">
          What converting would post now, without posting anything. Unsaved category choices aren&rsquo;t included.
        </p>
        <button
          type="button"
          onClick={loadPreview}
          disabled={previewing || running}
          className="rounded-lg border border-black/10 dark:border-white/15 px-4 py-2 text-sm hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50"
        >
          <BusyLabel busy={previewing} label="Working it out…">
            {preview ? "Preview again" : "Preview"}
          </BusyLabel>
        </button>
        {preview && <PreviewView preview={preview} />}
      </section>

      {/* 3. Convert */}
      <section>
        <h3 className="text-sm font-semibold mb-1">3. Convert</h3>
        <p className="text-xs text-black/50 dark:text-white/50 mb-3 max-w-3xl">
          Posts every record not in the journal yet, in batches. Anything that can&rsquo;t post (no exchange rate for
          its month) waits in Waiting to post with the reason, and posts once that&rsquo;s fixed. Each entry names you
          as the one who posted it.
        </p>
        {isSuperAdmin ? (
          <span className="btn-glow inline-block">
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={running || saving || left === 0}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              <BusyLabel busy={running} label="Converting…">
                {left === 0 ? "Nothing left to convert" : converted ? "Convert the rest" : "Convert history"}
              </BusyLabel>
            </button>
          </span>
        ) : (
          <p className="text-sm text-black/50 dark:text-white/50">Only a Super Admin can convert history.</p>
        )}
        {progress && (
          <div className="mt-3 text-sm space-y-1">
            <p className={progress.done && progress.waiting === 0 ? "text-green-700 dark:text-green-400" : ""}>
              {progress.done ? "Done. " : "Working… "}
              {progress.posted} {progress.posted === 1 ? "entry" : "entries"} posted from {progress.processed}{" "}
              {progress.processed === 1 ? "record" : "records"}
              {progress.nothing > 0 ? `; ${progress.nothing} had nothing to post (drafts, pending or rejected)` : ""}
              {progress.waiting > 0 ? `; ${progress.waiting} waiting (see Waiting to post)` : ""}
              {!progress.done && progress.left > 0 ? `. ${progress.left} to go.` : "."}
            </p>
            {runErrors.length > 0 && (
              <ul className="text-xs text-black/60 dark:text-white/60 list-disc pl-5">
                {runErrors.map((e) => (
                  <li key={`${e.type}:${e.id}`}>
                    {sourceRef(e.type, e.id)}: {e.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <AnimatePresence>
        {confirming && (
          <ConfirmModal
            title="Convert history"
            message={`Post the ${left} ${left === 1 ? "record" : "records"} from before automatic posting started, each on its own date? Categories left on Suspense go there. Posted entries are never edited: a later correction reverses them.`}
            confirmLabel="Convert"
            danger={false}
            onConfirm={convert}
            onCancel={() => setConfirming(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function choicesFrom(rows: CategoryMappingRow[]): Record<string, number | null> {
  return Object.fromEntries(rows.map((r) => [rowKey(r), r.gl_account_id ?? r.suggested_gl_account_id]));
}

function PreviewView({ preview }: { preview: HistoryPreview }) {
  const base = preview.baseCurrency;
  const rows = preview.bySource.filter((s) => s.records > 0);
  return (
    <div className="mt-4 space-y-5">
      {rows.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">There are no records from before automatic posting started.</p>
      ) : (
        <div className={panelClass}>
          <table className="w-full text-sm">
            <thead>
              <tr className={headClass}>
                <th className={`${cellClass} font-normal`}>Records</th>
                <th className={`${cellClass} font-normal text-right`}>From before</th>
                <th className={`${cellClass} font-normal text-right`}>In the journal</th>
                <th className={`${cellClass} font-normal text-right`}>Would post</th>
                <th className={`${cellClass} font-normal text-right`}>Nothing to post</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.type} className="border-t border-black/5 dark:border-white/10">
                  <td className={cellClass}>{sourceLabel(s.type)}</td>
                  <td className={`${cellClass} text-right`}>{s.records}</td>
                  <td className={`${cellClass} text-right`}>{s.inJournal}</td>
                  <td className={`${cellClass} text-right`}>
                    {s.toPost}
                    {s.entries > s.toPost && <span className="text-xs text-black/50 dark:text-white/50"> ({s.entries} entries)</span>}
                  </td>
                  <td className={`${cellClass} text-right`}>{s.nothing}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {preview.missingRates.length > 0 && (
        <div className="text-sm text-amber-800 dark:text-amber-300">
          <p className="font-medium">These months have no exchange rate yet, so their entries would wait:</p>
          <ul className="list-disc pl-5">
            {preview.missingRates.map((m) => (
              <li key={`${m.currency}|${m.month}`}>
                {m.currency} {m.month}: {m.entries} {m.entries === 1 ? "entry" : "entries"}
              </li>
            ))}
          </ul>
          <p className="text-xs mt-1">Add them under Settings → Exchange rates first, or convert now and they post once added.</p>
        </div>
      )}
      {preview.inClosedPeriods > 0 && (
        <p className="text-sm text-black/60 dark:text-white/60">
          {preview.inClosedPeriods} {preview.inClosedPeriods === 1 ? "entry falls" : "entries fall"} in closed months. They post
          there anyway, as history.
        </p>
      )}
      {preview.problems.length > 0 && (
        <div className="text-sm text-red-600 dark:text-red-400">
          <p className="font-medium">These can&rsquo;t post as things stand:</p>
          <ul className="list-disc pl-5">
            {preview.problems.map((p) => (
              <li key={`${p.type}:${p.id}`}>
                {sourceRef(p.type, p.id)}: {p.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {preview.byAccount.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold mb-2">
            By account ({preview.entries} {preview.entries === 1 ? "entry" : "entries"}, in each record&rsquo;s own currency)
          </h4>
          <div className={panelClass}>
            <table className="w-full text-sm">
              <thead>
                <tr className={headClass}>
                  <th className={`${cellClass} font-normal`}>Account</th>
                  <th className={`${cellClass} font-normal`}>Currency</th>
                  <th className={`${cellClass} font-normal text-right`}>Debit</th>
                  <th className={`${cellClass} font-normal text-right`}>Credit</th>
                </tr>
              </thead>
              <tbody>
                {preview.byAccount.map((a) => (
                  <tr key={`${a.accountId}|${a.currency}`} className="border-t border-black/5 dark:border-white/10">
                    <td className={cellClass}>
                      {a.code} {a.name}
                    </td>
                    <td className={cellClass}>{a.currency}</td>
                    <td className={`${cellClass} text-right whitespace-nowrap`}>{money(a.debit, a.currency, base)}</td>
                    <td className={`${cellClass} text-right whitespace-nowrap`}>{money(a.credit, a.currency, base)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {preview.suspenseCount > 0 && (
        <div>
          <h4 className="text-xs font-semibold mb-1">
            Would go to Suspense ({preview.suspenseCount}
            {preview.suspenseCount > preview.suspense.length ? `, first ${preview.suspense.length} shown` : ""})
          </h4>
          <p className="text-xs text-black/50 dark:text-white/50 mb-2">
            Map their categories above to send them to an account instead. What stays here, the accountant moves later with a
            manual entry.
          </p>
          <div className={panelClass}>
            <table className="w-full text-sm">
              <thead>
                <tr className={headClass}>
                  <th className={`${cellClass} font-normal`}>Date</th>
                  <th className={`${cellClass} font-normal`}>Record</th>
                  <th className={`${cellClass} font-normal`}>Why</th>
                  <th className={`${cellClass} font-normal text-right`}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {preview.suspense.map((s, i) => (
                  <tr key={`${s.type}:${s.id}:${i}`} className="border-t border-black/5 dark:border-white/10 align-top">
                    <td className={`${cellClass} whitespace-nowrap`}>{s.date}</td>
                    <td className={cellClass}>
                      <div>{sourceRef(s.type, s.id)}</div>
                      <div className="text-xs text-black/50 dark:text-white/50">{s.description}</div>
                    </td>
                    <td className={`${cellClass} text-xs`}>{s.note || "—"}</td>
                    <td className={`${cellClass} text-right whitespace-nowrap`}>
                      {money(s.amount, s.currency, base) || "0"} {s.currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
