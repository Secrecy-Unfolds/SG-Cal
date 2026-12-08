"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import SectionLabel from "@/components/hud/SectionLabel";
import ConfirmModal from "@/components/ConfirmModal";
import { useSaveKey } from "@/components/useSaveKey";
import { formatMoney } from "@/lib/procurementDisplay";
import { FIXED_ASSET_STATUS_LABELS, accumulatedDepreciationTh, type FixedAssetRow } from "@/lib/fixedAssetsDisplay";
import type { FixedAssetsView } from "@/lib/fixedAssets";

// General Ledger → Fixed assets (0.5.85, A7 part 2): the depreciating
// inventory items and what the books hold for each; starting depreciation
// (the opening entry for assets already owned) and bringing a later asset
// in. Admins see it; the Super Admin starts and brings in.

const cellClass = "px-2 py-1.5 whitespace-nowrap";

// What the opening brings in for an asset as at `date` (the same rule the
// server posts: lib/fixedAssetsDisplay.ts openingLines).
function openingPreview(a: FixedAssetRow, date: string): { cost: number; depreciation: number } | null {
  if (a.status === "no_account" || a.status === "incomplete" || a.opening || !a.purchaseDate || a.purchaseDate > date) return null;
  const costTh = Math.round((a.cost ?? 0) * 1000);
  const dep = accumulatedDepreciationTh(costTh, a.purchaseDate, a.lifeMonths ?? 0, date);
  return { cost: a.purchaseInLedger ? 0 : costTh / 1000, depreciation: dep / 1000 };
}

export default function FixedAssetsClient({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const [view, setView] = useState<FixedAssetsView | null>(null);
  const [date, setDate] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "start" } | { kind: "bring"; asset: FixedAssetRow } | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const saveKey = useSaveKey();

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/fixed-assets");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't load the fixed assets");
        return;
      }
      setView(data);
      setDate((d) => d || data.suggestedStart);
    } catch {
      setError("Network error — check your connection and try again.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act() {
    if (!confirm) return;
    setBusy(true);
    setError(null);
    try {
      const res =
        confirm.kind === "start"
          ? await saveKey.post("/api/fixed-assets/start", { date })
          : await saveKey.post(`/api/fixed-assets/${confirm.asset.id}/bring-in`, {});
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't post it");
      else {
        setMessage(confirm.kind === "start" ? `Depreciation started as at ${date}` : `${confirm.asset.name} is in the books`);
        saveKey.reset();
        await load();
      }
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  // 0.5.86: post what's due now instead of waiting for the night.
  async function runNow() {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/fixed-assets/run", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't post the depreciation");
      else {
        const runs = (data.runs ?? []) as { periodEnd: string; status: string }[];
        setMessage(runs.length === 0 ? "Nothing was due" : `Done: ${runs.map((r) => `${r.periodEnd} ${r.status.replace("_", " ")}`).join(", ")}`);
        await load();
      }
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setRunning(false);
    }
  }

  if (!view) return error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : <HudLoader label="Loading fixed assets" />;

  const money = (n: number | null, currency: string) => (n === null ? "—" : formatMoney(n, currency));
  const previews = view.since ? [] : view.assets.map((a) => ({ a, p: openingPreview(a, date) })).filter((x) => x.p !== null);

  return (
    <div className="space-y-4">
      <p className="text-sm text-black/60 dark:text-white/60">
        Inventory items marked &ldquo;Depreciating&rdquo; with an equipment account are the company&apos;s fixed assets. Their cost sits in that account
        and reaches expenses through depreciation, posted at each month-end (straight line over their useful life).
      </p>
      {message && <p className="text-sm text-green-700 dark:text-green-400">{message}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {view.since ? (
        <div className="space-y-2">
          <p className="text-sm">
            Depreciation started with the opening as at <span className="font-medium">{view.since}</span>; it posts by itself the night after each
            month-end.
            {view.due > 0 ? ` ${view.due} month-end${view.due === 1 ? " is" : "s are"} due.` : ""}
          </p>
          {isSuperAdmin && view.due > 0 && (
            <button onClick={runNow} disabled={running} className="text-xs text-accent hover:underline disabled:opacity-50">
              {running ? "Posting…" : "Post due depreciation now"}
            </button>
          )}
          {view.runs.length > 0 && (
            <ul className="text-xs text-black/60 dark:text-white/60">
              {view.runs.map((r) => (
                <li key={r.period_end}>
                  {r.period_end}: {r.status === "posted" ? "posted" : r.status === "nothing" ? "nothing to post" : "skipped (closed period)"}
                  {r.note ? ` — ${r.note}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-3 text-sm">
          <div className="font-medium">Start depreciation</div>
          <p className="text-black/60 dark:text-white/60">
            One opening entry, as at a month-end, brings in the assets already owned: each one&apos;s cost (unless its purchase is already in the
            ledger) and the depreciation used up so far, the difference against Retained earnings. Depreciation then posts every month-end after it.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">As at (a month-end)</label>
              <input
                type="date"
                className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm dark:[color-scheme:dark]"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            {isSuperAdmin ? (
              <span className="btn-glow inline-block">
                <button onClick={() => setConfirm({ kind: "start" })} disabled={!date} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
                  Start depreciation
                </button>
              </span>
            ) : (
              <span className="text-xs text-black/40 dark:text-white/40 pb-2">Only a Super Admin can start it.</span>
            )}
          </div>
          {previews.length === 0 ? (
            <p className="text-xs text-black/50 dark:text-white/50">No asset bought by then is ready to bring in; the opening would post nothing.</p>
          ) : (
            <table className="text-xs">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40">
                  <th className={`${cellClass} text-left`}>Asset</th>
                  <th className={`${cellClass} text-right`}>Cost brought in</th>
                  <th className={`${cellClass} text-right`}>Depreciation used up</th>
                </tr>
              </thead>
              <tbody>
                {previews.map(({ a, p }) => (
                  <tr key={a.id} className="border-t border-black/5 dark:border-white/10">
                    <td className={cellClass}>
                      {a.name}
                      {a.purchaseInLedger && <span className="text-black/40 dark:text-white/40"> (purchase already in the ledger)</span>}
                    </td>
                    <td className={`${cellClass} text-right tabular-nums`}>{money(p!.cost, a.currency)}</td>
                    <td className={`${cellClass} text-right tabular-nums`}>{money(p!.depreciation, a.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </HudFrame>
      )}

      <section>
        <SectionLabel>Depreciating assets</SectionLabel>
        {view.assets.length === 0 ? (
          <p className="text-sm text-black/50 dark:text-white/50">No inventory item is marked &ldquo;Depreciating&rdquo; yet.</p>
        ) : (
          <div className="overflow-x-auto bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 border-b border-black/5 dark:border-white/10">
                  <th className={`${cellClass} text-left`}>Asset</th>
                  <th className={`${cellClass} text-left`}>Account</th>
                  <th className={`${cellClass} text-right`}>Cost</th>
                  <th className={`${cellClass} text-left`}>Bought</th>
                  <th className={`${cellClass} text-right`}>Life</th>
                  <th className={`${cellClass} text-right`}>Depreciation in the books</th>
                  <th className={`${cellClass} text-right`}>Book value</th>
                  <th className={`${cellClass} text-left`}>Status</th>
                </tr>
              </thead>
              <tbody>
                {view.assets.map((a) => (
                  <tr key={a.id} className="border-b border-black/5 dark:border-white/10 last:border-0">
                    <td className={cellClass}>{a.name}</td>
                    <td className={cellClass}>{a.accountLabel ?? <span className="text-black/40 dark:text-white/40">—</span>}</td>
                    <td className={`${cellClass} text-right tabular-nums`}>{money(a.cost, a.currency)}</td>
                    <td className={cellClass}>{a.purchaseDate ?? "—"}</td>
                    <td className={`${cellClass} text-right`}>{a.lifeMonths ? `${a.lifeMonths} mo` : "—"}</td>
                    <td className={`${cellClass} text-right tabular-nums`}>{a.status === "in_books" ? money(a.depreciationInBooks, a.currency) : "—"}</td>
                    <td className={`${cellClass} text-right tabular-nums`}>
                      {a.status === "in_books" && a.cost !== null ? money(a.cost - a.depreciationInBooks, a.currency) : "—"}
                    </td>
                    <td className={cellClass}>
                      <span className={a.status === "in_books" ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-300"}>
                        {FIXED_ASSET_STATUS_LABELS[a.status]}
                      </span>
                      {view.since && a.status === "not_in_books" && isSuperAdmin && (
                        <button onClick={() => setConfirm({ kind: "bring", asset: a })} className="ml-2 text-xs text-accent hover:underline">
                          Bring into the books
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AnimatePresence>
        {confirm && (
          <ConfirmModal
            title={confirm.kind === "start" ? `Start depreciation as at ${date}?` : `Bring ${confirm.asset.name} into the books?`}
            message={
              confirm.kind === "start"
                ? `This posts the opening entry dated ${date} for the ${previews.length} asset${previews.length === 1 ? "" : "s"} listed, and depreciation then posts every month-end after it. It's done once.`
                : `This posts its cost against Retained earnings, with the depreciation used up so far, as at the last month-end. Use it for an asset that was given to the company or bought without a purchase order.`
            }
            confirmLabel={confirm.kind === "start" ? "Start depreciation" : "Bring it in"}
            danger={false}
            loading={busy}
            onConfirm={act}
            onCancel={() => setConfirm(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
