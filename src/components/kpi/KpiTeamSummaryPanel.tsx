"use client";

import { useEffect, useState } from "react";
import type { KpiPeriodRow, TeamKpiSummaryRow } from "@/lib/kpi";
import { HudLoader } from "@/components/hud/Spinner";

const selectClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm";

// Phase 4: pending vs. scored counts per direct report for one period —
// aggregate-only, same shape as the existing Team Lead "sibling Teams"
// dashboard summary. "View" jumps the Goals tab straight to that person.
export default function KpiTeamSummaryPanel({
  periods,
  periodId,
  onPeriodIdChange,
  onView,
}: {
  periods: KpiPeriodRow[];
  periodId: number | "";
  onPeriodIdChange: (id: number) => void;
  onView: (employeeId: number) => void;
}) {
  const [rows, setRows] = useState<TeamKpiSummaryRow[]>([]);
  const [loading, setLoading] = useState(false);
  // A failed load would otherwise look like a team with nothing set.
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (periodId === "") {
      setRows([]);
      return;
    }
    setLoading(true);
    setLoadError(null);
    fetch(`/api/kpis/team-summary?periodId=${periodId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Couldn't load the team summary");
        setRows(data.summary ?? []);
      })
      .catch((e: unknown) => {
        setRows([]);
        // fetch() itself rejects with a TypeError when the request never got through.
        setLoadError(e instanceof TypeError ? "Network error — check your connection and try again." : (e as Error).message);
      })
      .finally(() => setLoading(false));
  }, [periodId]);

  if (periods.length === 0) {
    return <p className="text-sm text-black/60 dark:text-white/60">No KPI periods yet.</p>;
  }

  return (
    <div>
      <label className="block text-sm mb-6 sm:max-w-xs">
        <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Period</span>
        <select className={selectClass} value={periodId} onChange={(e) => onPeriodIdChange(Number(e.target.value))}>
          {periods.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.status})
            </option>
          ))}
        </select>
      </label>

      {loadError && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{loadError}</p>}
      {/* On a failed load the error stands alone — the empty table under it
          would otherwise claim "No direct reports yet". */}
      {loading ? (
        <HudLoader label="Loading" />
      ) : loadError ? null : (
        <div className="rounded-2xl border border-black/5 dark:border-white/10 overflow-x-auto bg-white dark:bg-neutral-900">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3 text-right">Pending</th>
                <th className="px-4 py-3 text-right">Scored</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-black/50 dark:text-white/50">
                    No direct reports yet.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.employee_id} className="border-t border-black/5 dark:border-white/10">
                  <td className="px-4 py-3">{r.employee_username}</td>
                  <td className="px-4 py-3 text-right">{r.pending}</td>
                  <td className="px-4 py-3 text-right">{r.scored}</td>
                  <td className="px-4 py-3 text-right">{r.total}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => onView(r.employee_id)} className="text-xs text-accent dark:text-blue-300">
                      View
                    </button>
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
