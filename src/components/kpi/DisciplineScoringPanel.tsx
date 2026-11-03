"use client";

import { useEffect, useState } from "react";
import type { KpiPeriodRow } from "@/lib/kpi";
import type { Employee } from "@/components/kpi/KpiPageClient";
import BusyLabel from "@/components/hud/BusyLabel";
import { HudLoader } from "@/components/hud/Spinner";

const selectClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm";

type DimensionEntry = {
  dimension: {
    id: number;
    key: string;
    label: string;
    category: "auto" | "rated";
    scale: "percentage" | "rating_1_5";
  };
  value: number | null;
  comment: string;
  scored_by_username: string | null;
  scored_at: string | null;
};

function RatedRow({
  entry,
  periodOpen,
  onSave,
}: {
  entry: DimensionEntry;
  periodOpen: boolean;
  onSave: (dimensionId: number, score: number, comment: string) => Promise<string | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [score, setScore] = useState(entry.value !== null ? String(entry.value) : "");
  const [comment, setComment] = useState(entry.comment);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const n = Number(score);
    if (!Number.isFinite(n) || n < 1 || n > 5) {
      setError("Score must be between 1 and 5");
      return;
    }
    setSaving(true);
    setError(null);
    const err = await onSave(entry.dimension.id, n, comment);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    setEditing(false);
  }

  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-black/5 dark:border-white/10 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{entry.dimension.label}</div>
        {!editing ? (
          <div className="text-xs text-black/50 dark:text-white/50 mt-0.5">
            {entry.value !== null ? (
              <>
                {entry.value}/5
                {entry.comment && <span> — {entry.comment}</span>}
                {entry.scored_by_username && <span> · scored by {entry.scored_by_username}</span>}
              </>
            ) : (
              "Not yet scored"
            )}
          </div>
        ) : (
          <div className="mt-2 space-y-2 max-w-xs">
            <input
              type="number"
              min={1}
              max={5}
              step={1}
              value={score}
              onChange={(e) => setScore(e.target.value)}
              className={selectClass}
              placeholder="1-5"
            />
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={2}
              className={selectClass}
              placeholder="Comment (optional)"
            />
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="px-3 py-1.5 text-xs rounded-lg bg-accent text-ink font-semibold disabled:opacity-50"
              >
                <BusyLabel busy={saving} label="Saving...">Save</BusyLabel>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setScore(entry.value !== null ? String(entry.value) : "");
                  setComment(entry.comment);
                  setError(null);
                }}
                disabled={saving}
                className="px-3 py-1.5 text-xs rounded-lg border border-black/10 dark:border-white/10"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
      {!editing && periodOpen && (
        <button type="button" onClick={() => setEditing(true)} className="text-xs text-accent dark:text-blue-300 shrink-0">
          {entry.value !== null ? "Edit" : "Score"}
        </button>
      )}
    </div>
  );
}

// Employee Productivity & Discipline KPIs, Phase 1 — the scoring UI. Same
// period/employee selector shape as KpiGoalsPanel, but no "add a goal"
// step: all 24 dimensions already exist (seeded in the DB), this panel
// just shows/edits a score against each. "Auto" dimensions are read-only
// (computed server-side — see lib/disciplineKpi.ts); only "rated" ones get
// the inline Score/Edit flow.
export default function DisciplineScoringPanel({
  periods,
  employees,
  isAdmin,
  periodId,
  employeeId,
  onPeriodIdChange,
  onEmployeeIdChange,
}: {
  periods: KpiPeriodRow[];
  employees: Employee[];
  isAdmin: boolean;
  periodId: number | "";
  employeeId: number | "";
  onPeriodIdChange: (id: number) => void;
  onEmployeeIdChange: (id: number) => void;
}) {
  const [entries, setEntries] = useState<DimensionEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const period = periods.find((p) => p.id === periodId) ?? null;
  const periodOpen = period?.status === "open";

  async function load() {
    if (periodId === "" || employeeId === "") {
      setEntries([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/discipline-scores?periodId=${periodId}&employeeId=${employeeId}`);
      if (res.ok) {
        setEntries((await res.json()).dimensions);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not load dimensions");
      }
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodId, employeeId]);

  async function saveScore(dimensionId: number, score: number, comment: string): Promise<string | null> {
    let res: Response;
    try {
      res = await fetch("/api/discipline-scores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodId, employeeId, dimensionId, score, comment }),
      });
    } catch {
      return "Network error — check your connection and try again.";
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "Could not save the score";
    }
    await load();
    return null;
  }

  if (employees.length === 0) {
    return (
      <p className="text-sm text-black/60 dark:text-white/60">
        {isAdmin ? "No employees yet." : "You don't have any direct reports yet."}
      </p>
    );
  }
  if (periods.length === 0) {
    return (
      <p className="text-sm text-black/60 dark:text-white/60">
        No Discipline periods yet.{isAdmin ? " Open one from the Periods tab." : " An Admin needs to open one first."}
      </p>
    );
  }

  const autoEntries = entries.filter((e) => e.dimension.category === "auto");
  const ratedEntries = entries.filter((e) => e.dimension.category === "rated");

  return (
    <div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <label className="text-sm">
          <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Period</span>
          <select className={selectClass} value={periodId} onChange={(e) => onPeriodIdChange(Number(e.target.value))}>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.status})
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs uppercase tracking-wide text-black/50 dark:text-white/50 mb-1">Employee</span>
          <select className={selectClass} value={employeeId} onChange={(e) => onEmployeeIdChange(Number(e.target.value))}>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.username}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>}
      {!periodOpen && period && (
        <p className="text-xs text-black/40 dark:text-white/40 mb-4">
          This period is closed — dimensions can&apos;t be scored, shown read-only.
        </p>
      )}

      {loading ? (
        <HudLoader label="Loading" />
      ) : (
        <div className="space-y-6">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-black/40 dark:text-white/40 mb-2">
              Auto-computed from existing data
            </h3>
            <div className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
              {autoEntries.map((e) => (
                <div key={e.dimension.id} className="flex items-center justify-between py-1.5 text-sm">
                  <span>{e.dimension.label}</span>
                  <span className="text-black/60 dark:text-white/60">{e.value !== null ? `${e.value}%` : "N/A"}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-black/40 dark:text-white/40 mb-2">
              Scored by reviewer (1-5)
            </h3>
            <div className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
              {ratedEntries.map((e) => (
                <RatedRow key={e.dimension.id} entry={e} periodOpen={periodOpen} onSave={saveScore} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
