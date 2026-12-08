"use client";

import { useState } from "react";
import { formatBase, type TrialBalance } from "@/lib/gl/glDisplay";

// The trial balance at the end of a chosen day (0.5.43): every account's
// balance on its side, in the base currency. The totals match whenever the
// books balance, which the database guarantees entry by entry.
export default function TrialBalanceClient({ initial }: { initial: TrialBalance }) {
  const [data, setData] = useState(initial);
  const [asOf, setAsOf] = useState(initial.asOf);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(date: string) {
    setAsOf(date);
    if (!date) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/gl/trial-balance?asOf=${encodeURIComponent(date)}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Couldn't load the trial balance");
        return;
      }
      setData(body as TrialBalance);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  const balanced = Math.round(data.totalDebit * 1000) === Math.round(data.totalCredit * 1000);
  const money = (n: number) => (n === 0 ? "" : formatBase(n, data.baseCurrency));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <label className="text-xs space-y-1">
          <span className="block text-black/50 dark:text-white/50">As at the end of</span>
          <input
            type="date"
            value={asOf}
            onChange={(e) => load(e.target.value)}
            className="rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-1.5 text-sm dark:[color-scheme:dark]"
          />
        </label>
        {data.rows.length > 0 && (
          <span className={`text-sm ${balanced ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>
            {balanced ? "Debits and credits agree" : "Debits and credits differ"}
          </span>
        )}
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}

      {data.rows.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No account has a balance at the end of {data.asOf}.</p>
      ) : (
        <div className={`bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl overflow-x-auto ${loading ? "opacity-60" : ""}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[10px] font-mono uppercase tracking-wide text-black/40 dark:text-white/40 text-left">
                <th className="px-4 py-2 font-normal w-20">Code</th>
                <th className="px-4 py-2 font-normal">Account</th>
                <th className="px-4 py-2 font-normal text-right">Debit</th>
                <th className="px-4 py-2 font-normal text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.account_id} className="border-t border-black/5 dark:border-white/10">
                  <td className="px-4 py-2 font-mono text-xs">{r.code}</td>
                  <td className="px-4 py-2">{r.name}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">{money(r.debit)}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">{money(r.credit)}</td>
                </tr>
              ))}
              <tr className="border-t border-black/10 dark:border-white/20 font-semibold">
                <td className="px-4 py-2" colSpan={2}>
                  Total
                </td>
                <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(data.totalDebit, data.baseCurrency)}</td>
                <td className="px-4 py-2 text-right whitespace-nowrap">{formatBase(data.totalCredit, data.baseCurrency)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
