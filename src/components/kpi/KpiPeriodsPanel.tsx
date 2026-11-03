"use client";

import { useState } from "react";
import type { KpiPeriodKind, KpiPeriodRow } from "@/lib/kpi";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm";

export default function KpiPeriodsPanel({
  periods,
  onPeriodsChange,
  isSuperAdmin,
  kind = "goals",
}: {
  periods: KpiPeriodRow[];
  onPeriodsChange: (periods: KpiPeriodRow[]) => void;
  isSuperAdmin: boolean;
  // Employee Productivity & Discipline KPIs (Phase 1) reuse this exact
  // component for its own periods — same open/closed pattern, just a
  // different `kind` — rather than a near-duplicate file.
  kind?: KpiPeriodKind;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  // Opening/closing a period, or reloading the list, failed. The create
  // form keeps its own `error`, shown inside that form.
  const [listError, setListError] = useState<string | null>(null);

  async function refresh() {
    try {
      const res = await fetch(`/api/kpi-periods?kind=${kind}`);
      if (!res.ok) throw new Error("reload failed");
      onPeriodsChange((await res.json()).periods);
    } catch {
      setListError("Saved, but the list couldn't reload — refresh the page.");
    }
  }

  async function createPeriod(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let res: Response;
    try {
      res = await fetch("/api/kpi-periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, startDate, endDate, kind }),
      });
    } catch {
      setError("Network error — check your connection and try again.");
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not create the period");
      return;
    }
    setName("");
    setStartDate("");
    setEndDate("");
    setCreating(false);
    await refresh();
  }

  async function setStatus(id: number, status: "open" | "closed") {
    setBusyId(id);
    setListError(null);
    try {
      const res = await fetch(`/api/kpi-periods/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setListError(data.error ?? `Could not ${status === "open" ? "reopen" : "close"} the period`);
        return;
      }
      await refresh();
    } catch {
      setListError("Network error — check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        {!creating && (
          <button type="button" onClick={() => setCreating(true)} className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold">
            + New period
          </button>
        )}
      </div>

      {creating && (
        <form onSubmit={createPeriod} className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-5 mb-6 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-sm">
              <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Name</span>
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Q1 2027" required />
            </label>
            <label className="text-sm">
              <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Start date</span>
              <input type="date" className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </label>
            <label className="text-sm">
              <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">End date</span>
              <input type="date" className={inputClass} value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
            </label>
          </div>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="px-4 py-2 text-sm rounded-lg border border-black/10 dark:border-white/10">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold">
              Create
            </button>
          </div>
        </form>
      )}

      {listError && <p className="text-sm text-red-600 dark:text-red-400 mb-3">{listError}</p>}
      <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Start</th>
              <th className="px-4 py-3">End</th>
              <th className="px-4 py-3">Status</th>
              {kind === "goals" && <th className="px-4 py-3 text-right">Goals</th>}
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {periods.length === 0 && (
              <tr>
                <td colSpan={kind === "goals" ? 6 : 5} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                  No {kind === "goals" ? "KPI" : "Discipline"} periods yet.
                </td>
              </tr>
            )}
            {periods.map((p) => (
              <tr key={p.id} className="border-t border-black/5 dark:border-white/10">
                <td className="px-4 py-3">{p.name}</td>
                <td className="px-4 py-3">{p.start_date}</td>
                <td className="px-4 py-3">{p.end_date}</td>
                <td className="px-4 py-3 capitalize">{p.status}</td>
                {kind === "goals" && <td className="px-4 py-3 text-right">{p.goal_count}</td>}
                <td className="px-4 py-3 text-right">
                  {p.status === "open" ? (
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => setStatus(p.id, "closed")}
                      className="text-xs text-red-600 dark:text-red-400 disabled:opacity-40"
                    >
                      Close
                    </button>
                  ) : isSuperAdmin ? (
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => setStatus(p.id, "open")}
                      className="text-xs text-accent dark:text-blue-300 disabled:opacity-40"
                    >
                      Reopen
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
