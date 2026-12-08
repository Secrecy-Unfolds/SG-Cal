"use client";

import { useState } from "react";
import BusyLabel from "@/components/hud/BusyLabel";
import { sourceLabel } from "@/lib/gl/glDisplay";
import type { GlWaitingRow } from "@/lib/gl/postings";
import { currencyDecimals } from "@/lib/moneyPrecision";

// General Ledger → Waiting to post (0.5.45): changes the automatic postings
// couldn't make yet, each with the reason. Fixing the reason (adding that
// month's exchange rate, reopening a period) and trying again posts them;
// the scheduled sweeps also try again on their own.
export default function WaitingToPostClient({
  rows,
  onRowsChange,
}: {
  rows: GlWaitingRow[];
  onRowsChange: (rows: GlWaitingRow[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; good: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/gl/waiting", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Couldn't try again");
        return;
      }
      onRowsChange(body.rows as GlWaitingRow[]);
      const left = (body.rows as GlWaitingRow[]).length;
      setMessage(
        body.synced > 0
          ? { text: `${body.synced} brought up to date. ${left === 0 ? "Nothing is left waiting." : `${left} still waiting.`}`, good: true }
          : left === 0
            ? { text: "Nothing is left waiting.", good: true }
            : { text: "Still waiting: the reasons below haven't changed.", good: false }
      );
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const amount = (r: GlWaitingRow) => {
    const n = r.amount === null ? NaN : parseFloat(r.amount);
    return Number.isFinite(n)
      ? `${n.toLocaleString("en-US", { minimumFractionDigits: currencyDecimals(r.currency), maximumFractionDigits: currencyDecimals(r.currency) })} ${r.currency ?? ""}`
      : "—";
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <p className="text-xs text-black/50 dark:text-white/50 max-w-2xl">
          Changes that couldn&rsquo;t post to the journal yet, with the reason. Fix the reason, for example by adding
          that month&rsquo;s exchange rate or reopening the period, then try again. The app also tries again on its own.
        </p>
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={retry}
            disabled={busy}
            className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            <BusyLabel busy={busy} label="Trying…">
              Try again now
            </BusyLabel>
          </button>
        </span>
      </div>

      {message && (
        <p className={`text-sm mb-3 ${message.good ? "text-green-700 dark:text-green-400" : "text-black/60 dark:text-white/60"}`}>
          {message.text}
        </p>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>}

      {rows.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">Nothing is waiting. Every change so far is in the journal.</p>
      ) : (
        <div className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 text-left">
                <th className="px-4 py-2 font-normal">Change</th>
                <th className="px-4 py-2 font-normal">Date</th>
                <th className="px-4 py-2 font-normal text-right">Amount</th>
                <th className="px-4 py-2 font-normal">Why it&rsquo;s waiting</th>
                <th className="px-4 py-2 font-normal">Tried</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.source_type}:${r.source_id}`} className="border-t border-black/5 dark:border-white/10 align-top">
                  <td className="px-4 py-2">
                    <div className="font-medium">
                      {sourceLabel(r.source_type)} #{r.source_id}
                    </div>
                    <div className="text-xs text-black/50 dark:text-white/50">{r.label ?? "(no longer exists)"}</div>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">{r.date ?? "—"}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">{amount(r)}</td>
                  <td className="px-4 py-2 max-w-md">{r.last_error}</td>
                  <td className="px-4 py-2 whitespace-nowrap text-xs text-black/50 dark:text-white/50">
                    {r.attempts}× · last {r.last_attempt_at}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
