"use client";

import { useEffect, useState } from "react";
import { HudFrame } from "@/components/hud/HudFrame";
import type { MyKpiRow } from "@/lib/kpi";
import { HudLoader } from "@/components/hud/Spinner";

// Phase 3: read-only, on Profile — the employee sees their own goals and,
// once scored, the result and the manager's comment, but can't edit
// anything (confirmed via AskUserQuestion when this module was scoped).
export default function MyKPIsCard() {
  const [kpis, setKpis] = useState<MyKpiRow[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load would otherwise read as "no goals set".
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/kpis/mine")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Couldn't load your KPIs");
        setKpis(data.kpis ?? []);
      })
      .catch((e: unknown) => {
        // fetch() itself rejects with a TypeError when the request never got through.
        setLoadError(e instanceof TypeError ? "Network error — check your connection and try again." : (e as Error).message);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-6">
        <HudLoader label="Loading" />
      </HudFrame>
    );
  }

  if (loadError) {
    return (
      <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-6">
        <p className="text-sm text-red-600 dark:text-red-400">{loadError}</p>
      </HudFrame>
    );
  }

  // Group by period, most recent first — listMyKpis() already orders rows
  // this way, so Map insertion order does the grouping for free.
  const byPeriod = new Map<number, { name: string; status: string; start: string; end: string; kpis: MyKpiRow[] }>();
  for (const k of kpis) {
    const existing = byPeriod.get(k.period_id);
    if (existing) existing.kpis.push(k);
    else byPeriod.set(k.period_id, { name: k.period_name, status: k.period_status, start: k.period_start_date, end: k.period_end_date, kpis: [k] });
  }

  return (
    <HudFrame corners="all" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-2xl p-6 space-y-5">
      <h2 className="font-heading font-semibold text-sm uppercase tracking-wide">My KPIs</h2>

      {byPeriod.size === 0 && <p className="text-sm text-black/50 dark:text-white/50">No goals set yet.</p>}

      {[...byPeriod.values()].map((period) => (
        <div key={period.name} className="space-y-2">
          <div className="text-xs uppercase tracking-wide text-black/40 dark:text-white/40">
            {period.name} ({period.start} – {period.end}) · {period.status}
          </div>
          {period.kpis.map((k) => (
            <div key={k.id} className="rounded-xl border border-black/5 dark:border-white/10 p-3">
              <div className="font-medium text-sm">{k.title}</div>
              {k.description && <div className="text-sm text-black/60 dark:text-white/60 mt-1">{k.description}</div>}
              <div className="text-xs text-black/40 dark:text-white/40 mt-2">
                {k.target && <>Target: {k.target} · </>}
                Status: {k.status}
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
          ))}
        </div>
      ))}
    </HudFrame>
  );
}
