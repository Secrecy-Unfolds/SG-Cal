"use client";

import Link from "next/link";
import { HudFrame } from "@/components/hud/HudFrame";
import type { RoundEntryRow } from "@/lib/fundingRounds";
import { ROUND_STAGE_BADGE_CLASS, ROUND_STAGE_LABELS, groupedAmount } from "@/lib/relationsDisplay";
import { formatPct } from "@/lib/capTableDisplay";

// An investor's funding rounds on its page (0.5.102): where it stands in
// each, with what it committed. Rounds are run from the round's own page.
// 0.5.125: its stake on the cap table, when it holds anything.
export default function OrgRoundsCard({
  entries,
  capStake = null,
}: {
  entries: RoundEntryRow[];
  capStake?: { issuedPct: number; fdPct: number } | null;
}) {
  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Funding rounds ({entries.length})</h2>
        <Link href="/relations?tab=rounds" className="text-sm text-accent dark:text-blue-300 hover:underline">
          All rounds →
        </Link>
      </div>
      {capStake && (
        <p className="text-sm mb-3">
          On the cap table: <strong className="tabular-nums">{formatPct(capStake.fdPct)}</strong> fully diluted
          {capStake.issuedPct > 0 && <span className="tabular-nums"> · {formatPct(capStake.issuedPct)} of the issued shares</span>} ·{" "}
          <Link href="/relations/cap-table" className="text-accent dark:text-blue-300 hover:underline">
            Cap table
          </Link>
        </p>
      )}
      {entries.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">Not in any round yet. Add it from a round&apos;s page.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {entries.map((e) => {
            const amount = e.stage === "committed" || e.stage === "invested" ? e.committed_amount : e.expected_amount;
            return (
              <li key={e.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <Link href={`/relations/rounds/${e.round_id}`} className="font-medium text-accent dark:text-blue-300 hover:underline">
                  {e.round_name}
                </Link>
                <span className="flex items-center gap-3">
                  {amount && (
                    <span className="tabular-nums text-black/60 dark:text-white/60">
                      {e.stage === "committed" || e.stage === "invested" ? "" : "expected "}
                      {groupedAmount(amount, e.round_currency)} {e.round_currency}
                    </span>
                  )}
                  <span className={`px-2 py-0.5 rounded-full text-xs ${ROUND_STAGE_BADGE_CLASS[e.stage]}`}>{ROUND_STAGE_LABELS[e.stage]}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </HudFrame>
  );
}
