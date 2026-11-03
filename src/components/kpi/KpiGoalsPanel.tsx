"use client";

import { useEffect, useState } from "react";
import type { KpiPeriodRow, KpiRow } from "@/lib/kpi";
import type { Employee } from "@/components/kpi/KpiPageClient";
import KpiGoalForm, { type KpiGoalFormValues } from "@/components/kpi/KpiGoalForm";
import KpiScoreForm, { type KpiScoreFormValues } from "@/components/kpi/KpiScoreForm";
import ConfirmModal from "@/components/ConfirmModal";
import { AnimatePresence } from "motion/react";
import { HudLoader } from "@/components/hud/Spinner";

const selectClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 px-3 py-2 text-sm";

const EMPTY_VALUES: KpiGoalFormValues = { title: "", description: "", target: "", weight: "" };

export default function KpiGoalsPanel({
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
  // Lifted into KpiPageClient (rather than local state) so the Team tab's
  // "View" action can jump the Goals tab straight to a given person/period.
  periodId: number | "";
  employeeId: number | "";
  onPeriodIdChange: (id: number) => void;
  onEmployeeIdChange: (id: number) => void;
}) {
  const [kpis, setKpis] = useState<KpiRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [scoringId, setScoringId] = useState<number | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<KpiRow | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const period = periods.find((p) => p.id === periodId) ?? null;
  const periodOpen = period?.status === "open";

  async function load() {
    if (periodId === "" || employeeId === "") {
      setKpis([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/kpis?periodId=${periodId}&employeeId=${employeeId}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't load the goals");
        return;
      }
      setKpis((await res.json()).kpis);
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

  async function submitNew(values: KpiGoalFormValues): Promise<string | null> {
    let res: Response;
    try {
      res = await fetch("/api/kpis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId,
          employeeId,
          title: values.title,
          description: values.description,
          target: values.target,
          weight: values.weight === "" ? null : Number(values.weight),
        }),
      });
    } catch {
      return "Network error — check your connection and try again.";
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "Could not add the goal";
    }
    setAdding(false);
    await load();
    return null;
  }

  async function submitEdit(id: number, values: KpiGoalFormValues): Promise<string | null> {
    let res: Response;
    try {
      res = await fetch(`/api/kpis/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: values.title,
          description: values.description,
          target: values.target,
          weight: values.weight === "" ? null : Number(values.weight),
        }),
      });
    } catch {
      return "Network error — check your connection and try again.";
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "Could not save the goal";
    }
    setEditingId(null);
    await load();
    return null;
  }

  async function submitScore(id: number, values: KpiScoreFormValues): Promise<string | null> {
    let res: Response;
    try {
      res = await fetch(`/api/kpis/${id}/score`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score: Number(values.score), comment: values.comment }),
      });
    } catch {
      return "Network error — check your connection and try again.";
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "Could not save the score";
    }
    setScoringId(null);
    await load();
    return null;
  }

  async function removeGoal(id: number) {
    setError(null);
    setWorking(true);
    try {
      const res = await fetch(`/api/kpis/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not delete the goal");
        return;
      }
      setDeletingGoal(null);
      await load();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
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
        No KPI periods yet.{isAdmin ? " Open one from the Periods tab." : " An Admin needs to open one first."}
      </p>
    );
  }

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

      {loading ? (
        <HudLoader label="Loading" />
      ) : (
        <div className="space-y-3 mb-6">
          {kpis.length === 0 && <p className="text-sm text-black/50 dark:text-white/50">No goals set for this period yet.</p>}
          {kpis.map((k) => {
            if (editingId === k.id) {
              return (
                <div key={k.id} className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
                  <KpiGoalForm
                    initial={{ title: k.title, description: k.description, target: k.target, weight: k.weight === null ? "" : String(k.weight) }}
                    submitLabel="Save"
                    onSubmit={(v) => submitEdit(k.id, v)}
                    onCancel={() => setEditingId(null)}
                  />
                </div>
              );
            }
            if (scoringId === k.id) {
              return (
                <div key={k.id} className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
                  <div className="font-medium text-sm mb-3">{k.title}</div>
                  <KpiScoreForm
                    initial={{ score: k.score === null ? "" : String(k.score), comment: k.score_comment }}
                    submitLabel={k.status === "scored" ? "Save score" : "Mark"}
                    onSubmit={(v) => submitScore(k.id, v)}
                    onCancel={() => setScoringId(null)}
                  />
                </div>
              );
            }
            return (
              <div key={k.id} className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium text-sm">{k.title}</div>
                    {k.description && <div className="text-sm text-black/60 dark:text-white/60 mt-1">{k.description}</div>}
                    <div className="text-xs text-black/40 dark:text-white/40 mt-2">
                      {k.target && <>Target: {k.target} · </>}
                      {k.weight !== null && <>Weight: {k.weight} · </>}
                      Status: {k.status}
                      {k.set_by_username && <> · Set by {k.set_by_username}</>}
                    </div>
                    {k.status === "scored" && (
                      <div className="text-xs mt-2 rounded-lg bg-accent/10 dark:bg-accent/15 px-3 py-2">
                        <span className="font-semibold">Score: {k.score}/5</span>
                        {k.score_comment && <span className="text-black/70 dark:text-white/70"> — {k.score_comment}</span>}
                        {k.scored_by_username && (
                          <div className="text-black/40 dark:text-white/40 mt-1">Scored by {k.scored_by_username}</div>
                        )}
                      </div>
                    )}
                  </div>
                  {periodOpen && (
                    <div className="flex gap-2 shrink-0 text-xs">
                      {k.status === "pending" && (
                        <button type="button" onClick={() => setEditingId(k.id)} className="text-accent dark:text-blue-300">
                          Edit
                        </button>
                      )}
                      <button type="button" onClick={() => setScoringId(k.id)} className="text-accent dark:text-blue-300">
                        {k.status === "scored" ? "Re-score" : "Score"}
                      </button>
                      {k.status === "pending" && (
                        <button type="button" onClick={() => setDeletingGoal(k)} className="text-red-600 dark:text-red-400">
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {periodOpen ? (
        adding ? (
          <div className="rounded-2xl border border-black/5 dark:border-white/10 bg-white dark:bg-neutral-900 p-4">
            <KpiGoalForm initial={EMPTY_VALUES} submitLabel="Add goal" onSubmit={submitNew} onCancel={() => setAdding(false)} />
          </div>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="px-4 py-2 text-sm rounded-lg bg-accent text-ink font-semibold">
            + Add goal
          </button>
        )
      ) : (
        <p className="text-xs text-black/40 dark:text-white/40">This period is closed — goals can&apos;t be added, changed, or scored.</p>
      )}

      <AnimatePresence>
        {deletingGoal && (
          <ConfirmModal
            title="Delete goal"
            message={`Delete "${deletingGoal.title}"? This can't be undone.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={() => removeGoal(deletingGoal.id)}
            onCancel={() => setDeletingGoal(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
