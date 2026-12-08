"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import { HudLoader } from "@/components/hud/Spinner";
import SectionLabel from "@/components/hud/SectionLabel";
import ConfirmModal from "@/components/ConfirmModal";
import { useSaveKey } from "@/components/useSaveKey";
import { formatMoney } from "@/lib/procurementDisplay";
import { entryNumber } from "@/lib/gl/glDisplay";
import type { YearClosingRow, YearEndStatus } from "@/lib/gl/yearEnd";

// General Ledger → Year-end close (0.5.82): a year's income and expenses
// into Retained earnings, and the year locked. Admins see it; the Super
// Admin closes and reopens (the user's choice, 2026-12-06).

const cellClass = "px-2 py-1.5 whitespace-nowrap";

export default function YearEndClient({ today, isSuperAdmin }: { today: string; isSuperAdmin: boolean }) {
  const thisYear = Number(today.slice(0, 4));
  // The latest year that has ended.
  const [year, setYear] = useState(thisYear - 1);
  const [status, setStatus] = useState<YearEndStatus | null>(null);
  const [closings, setClosings] = useState<YearClosingRow[] | null>(null);
  const [confirm, setConfirm] = useState<"close" | "reopen" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const saveKey = useSaveKey();

  const load = useCallback(async () => {
    setStatus(null);
    setError(null);
    try {
      const [s, c] = await Promise.all([fetch(`/api/gl/year-end/${year}`), fetch("/api/gl/year-end")]);
      const [sd, cd] = await Promise.all([s.json().catch(() => ({})), c.json().catch(() => ({}))]);
      if (!s.ok) setError(sd.error ?? "Couldn't load the year");
      else setStatus(sd.status);
      if (c.ok) setClosings(cd.closings);
    } catch {
      setError("Network error — check your connection and try again.");
    }
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act() {
    if (!confirm) return;
    setBusy(true);
    setError(null);
    try {
      const res =
        confirm === "close" ? await saveKey.post(`/api/gl/year-end/${year}`, {}) : await fetch(`/api/gl/year-end/${year}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? (confirm === "close" ? "Couldn't close the year" : "Couldn't reopen the year"));
      } else {
        setMessage(confirm === "close" ? `${year} is closed` : `${year} is reopened`);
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

  const years = Array.from({ length: 6 }, (_, i) => thisYear - i);
  const money = (n: number | string) => formatMoney(n, status?.baseCurrency ?? "OMR");
  const closed = status?.closing ?? null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-black/60 dark:text-white/60">
        Closing a year posts one entry dated 31 December that brings every income and expense account to zero and puts the year&apos;s profit or loss
        into Retained earnings, then locks 1 January to 31 December. Profit and loss still shows a closed year&apos;s income and expenses. Reopening
        the year reverses the entry and unlocks it.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Year</label>
          <select
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm"
            value={year}
            onChange={(e) => {
              setMessage(null);
              setYear(Number(e.target.value));
            }}
          >
            {years.map((y) => (
              <option key={y} value={y} className="bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100">
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>
      {message && <p className="text-sm text-green-700 dark:text-green-400">{message}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {status === null ? (
        !error && <HudLoader label="Loading the year" />
      ) : (
        <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-3 text-sm">
          {closed ? (
            <p>
              <span className="font-medium">{year} is closed</span>
              {closed.entry_id ? ` by ${entryNumber(closed.entry_id)}` : " (it had no income or expenses)"}: a{" "}
              {parseFloat(closed.profit) >= 0 ? "profit" : "loss"} of {money(Math.abs(parseFloat(closed.profit)))} went to Retained earnings. Closed by{" "}
              {closed.closed_by_username} on {new Date(closed.closed_at).toLocaleDateString()}.
            </p>
          ) : (
            <p>
              <span className="font-medium">{year} is open.</span> Closing it now would move{" "}
              {status.preview.accounts.length === 0
                ? "nothing: no income or expense account has a balance on 31 December"
                : `a ${status.preview.profit >= 0 ? "profit" : "loss"} of ${money(Math.abs(status.preview.profit))} into Retained earnings`}
              .
            </p>
          )}

          {status.preview.accounts.length > 0 && (
            <div className="overflow-x-auto">
              <table className="text-sm">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40">
                    <th className={`${cellClass} text-left`}>Account</th>
                    <th className={`${cellClass} text-right`}>{closed ? "Closed" : "To close"}</th>
                  </tr>
                </thead>
                <tbody>
                  {status.preview.accounts.map((a) => (
                    <tr key={a.code} className="border-t border-black/5 dark:border-white/10">
                      <td className={cellClass}>
                        {a.code} {a.name}
                      </td>
                      <td className={`${cellClass} text-right tabular-nums ${a.amount < 0 ? "text-red-600 dark:text-red-400" : ""}`}>{money(a.amount)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-black/10 dark:border-white/20 font-medium">
                    <td className={cellClass}>{status.preview.profit >= 0 ? "Profit" : "Loss"} to Retained earnings</td>
                    <td className={`${cellClass} text-right tabular-nums`}>{money(status.preview.profit)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-xs text-black/40 dark:text-white/40 px-2">Income shows as a plus, expenses as a minus, in the base currency.</p>
            </div>
          )}

          {status.blockers.length > 0 && (
            <div>
              <p className="text-xs font-medium">{closed ? "It can't be reopened yet:" : "It can't be closed yet:"}</p>
              <ul className="text-xs text-black/60 dark:text-white/60 list-disc pl-5">
                {status.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          )}
          {!closed && status.warnings.length > 0 && (
            <ul className="text-xs text-amber-700 dark:text-amber-300 list-disc pl-5">
              {status.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          {isSuperAdmin ? (
            <div>
              {closed ? (
                <button onClick={() => setConfirm("reopen")} disabled={status.blockers.length > 0} className="text-xs text-accent hover:underline disabled:opacity-50">
                  Reopen {year}
                </button>
              ) : (
                <span className="btn-glow inline-block">
                  <button
                    onClick={() => setConfirm("close")}
                    disabled={status.blockers.length > 0}
                    className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    Close {year}
                  </button>
                </span>
              )}
            </div>
          ) : (
            <p className="text-xs text-black/40 dark:text-white/40">Only a Super Admin can close or reopen a year.</p>
          )}
        </HudFrame>
      )}

      {closings && closings.length > 0 && (
        <section>
          <SectionLabel>Year-end closes</SectionLabel>
          <ul className="space-y-1 text-sm">
            {closings.map((c) => (
              <li key={c.id} className="text-black/70 dark:text-white/70">
                {c.year}: {parseFloat(c.profit) >= 0 ? "profit" : "loss"} {money(Math.abs(parseFloat(c.profit)))}
                {c.entry_id ? ` (${entryNumber(c.entry_id)})` : ""}, closed by {c.closed_by_username} on {new Date(c.closed_at).toLocaleDateString()}
                {c.reopened_at
                  ? `; reopened by ${c.reopened_by_username} on ${new Date(c.reopened_at).toLocaleDateString()}${c.reversal_entry_id ? ` (${entryNumber(c.reversal_entry_id)})` : ""}`
                  : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      <AnimatePresence>
        {confirm && (
          <ConfirmModal
            title={confirm === "close" ? `Close ${year}?` : `Reopen ${year}?`}
            message={
              confirm === "close"
                ? `This posts the closing entry dated 31 December ${year} (${status && status.preview.profit >= 0 ? "profit" : "loss"} ${money(
                    Math.abs(status?.preview.profit ?? 0)
                  )} to Retained earnings) and locks 1 January to 31 December ${year}: nothing more can be dated in it.`
                : `This reverses the closing entry and unlocks 1 January to 31 December ${year}, so entries can be dated in it again. Close it again when you're done.`
            }
            confirmLabel={confirm === "close" ? `Close ${year}` : `Reopen ${year}`}
            danger={confirm === "reopen"}
            loading={busy}
            onConfirm={act}
            onCancel={() => setConfirm(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
