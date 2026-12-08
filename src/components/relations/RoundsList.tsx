"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import PageHeader from "@/components/hud/PageHeader";
import { HudFrame } from "@/components/hud/HudFrame";
import { useAppRouter } from "@/components/useAppRouter";
import RoundFormModal from "@/components/relations/RoundFormModal";
import type { RoundRow } from "@/lib/fundingRounds";
import {
  ROUND_STATUS_BADGE_CLASS,
  ROUND_STATUS_LABELS,
  ROUND_TYPE_LABELS,
  roundTotals,
  groupedAmount,
  type RoundStage,
} from "@/lib/relationsDisplay";
import { formatMuscatDateOnly } from "@/lib/time";

export type EntryAmount = { round_id: number; stage: RoundStage; expected_amount: string | null; committed_amount: string | null };

export function dateLabel(iso: string | null): string | null {
  return iso ? formatMuscatDateOnly(new Date(`${iso}T00:00:00+04:00`)) : null;
}

// Committed against the target, as a bar (capped at full).
export function TargetBar({ committed, target }: { committed: number; target: number }) {
  const pct = target > 0 ? Math.min(100, (committed / target) * 100) : 0;
  return (
    <div className="h-2 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden" role="img" aria-label={`${pct.toFixed(0)}% of the target committed`}>
      <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

// The Funding rounds section (0.5.102): each round with what's committed
// against its target and what's still in the pipeline.
export default function RoundsList({ rounds, entries, canEdit }: { rounds: RoundRow[]; entries: EntryAmount[]; canEdit: boolean }) {
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);

  return (
    <div>
      <PageHeader label="INVESTOR & GOVERNMENT RELATIONS" title={`Funding rounds (${rounds.length})`}>
        {canEdit && (
          <span className="btn-glow inline-block shrink-0">
            <button onClick={() => setCreating(true)} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium">
              + New round
            </button>
          </span>
        )}
      </PageHeader>

      {rounds.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">No funding rounds yet.</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {rounds.map((r) => {
            const totals = roundTotals(r, entries.filter((e) => e.round_id === r.id));
            const target = Number(r.target_amount);
            const dates = [dateLabel(r.opens_on), dateLabel(r.closes_on)].filter(Boolean).join(" → ");
            return (
              <Link key={r.id} href={`/relations/rounds/${r.id}`} className="block card-glow rounded-xl">
                <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{r.name}</div>
                      <div className="text-xs text-black/50 dark:text-white/50">
                        {ROUND_TYPE_LABELS[r.round_type]}
                        {dates && ` · ${dates}`}
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-xs shrink-0 ${ROUND_STATUS_BADGE_CLASS[r.status]}`}>{ROUND_STATUS_LABELS[r.status]}</span>
                  </div>
                  <TargetBar committed={totals.committed} target={target} />
                  <div className="flex flex-wrap justify-between gap-2 text-xs">
                    <span>
                      <span className="font-semibold tabular-nums">{groupedAmount(totals.committed, r.currency)}</span>
                      <span className="text-black/50 dark:text-white/50">
                        {" "}
                        of {groupedAmount(target, r.currency)} {r.currency} committed
                      </span>
                    </span>
                    <span className="text-black/50 dark:text-white/50">
                      {totals.investors} investor{totals.investors === 1 ? "" : "s"} · {groupedAmount(totals.pipeline, r.currency)} in the pipeline
                    </span>
                  </div>
                </HudFrame>
              </Link>
            );
          })}
        </div>
      )}

      <AnimatePresence>
        {creating && (
          <RoundFormModal
            onClose={() => setCreating(false)}
            onSaved={(round) => {
              setCreating(false);
              router.push(`/relations/rounds/${round.id}`, "Round created");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
