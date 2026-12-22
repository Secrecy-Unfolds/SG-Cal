"use client";

import { useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import type { CrmTenderRow } from "@/lib/crmTenders";
import {
  CRM_BID_CRITERIA,
  CRM_BID_DECISION_LABELS,
  bidScoreSummary,
  type CrmBidDecision,
  type CrmBidScores,
} from "@/lib/crmDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// The bid / no-bid decision (0.5.116): score the four criteria 1-5, see the
// total and what it suggests, then decide. Approve on Sales only (the route
// checks). No bid closes the opportunity as Lost.
export default function CrmBidDecisionModal({
  opportunityId,
  opportunityName,
  isOpen,
  tender,
  onClose,
  onSaved,
}: {
  opportunityId: number;
  opportunityName: string;
  // the opportunity isn't Won or Lost yet (No bid then closes it)
  isOpen: boolean;
  tender: CrmTenderRow | null;
  onClose: () => void;
  onSaved: (decision: CrmBidDecision) => void;
}) {
  const [scores, setScores] = useState<CrmBidScores>({
    fit: tender?.score_fit ?? null,
    competition: tender?.score_competition ?? null,
    cost: tender?.score_cost ?? null,
    strategic: tender?.score_strategic ?? null,
  });
  const [decision, setDecision] = useState<CrmBidDecision>(tender?.decision ?? "pending");
  const [note, setNote] = useState(tender?.decision_note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = bidScoreSummary(scores);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/opportunities/${opportunityId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, scores, note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save the decision");
        return;
      }
      onSaved(decision);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} width="max-w-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">Bid or no bid</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 -mt-2">{opportunityName}. Score each from 1 (poor for us) to 5 (good for us).</p>

      <div className="space-y-3">
        {CRM_BID_CRITERIA.map((c) => (
          <div key={c.key} className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-medium">{c.label}</div>
              <div className="text-xs text-black/50 dark:text-white/50">{c.hint}</div>
            </div>
            <div className="flex gap-1" role="radiogroup" aria-label={c.label}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={scores[c.key] === n}
                  aria-label={`${c.label} ${n}`}
                  onClick={() => setScores({ ...scores, [c.key]: n })}
                  className={`h-8 w-8 rounded-md border text-sm tabular-nums ${
                    scores[c.key] === n
                      ? "border-accent bg-accent text-ink font-semibold"
                      : "border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-lg bg-black/[0.03] dark:bg-white/5 px-3 py-2 text-sm">
        {summary ? (
          <>
            <span className="font-semibold tabular-nums">{summary.total} / 20</span> · {summary.suggestion}
          </>
        ) : (
          <span className="text-black/50 dark:text-white/50">Score all four to see the total.</span>
        )}
      </div>

      <div className="space-y-1">
        <span className="text-sm font-medium">Decision</span>
        <div className="flex flex-wrap gap-2">
          {(["bid", "no_bid", "pending"] as const).map((d) => (
            <label
              key={d}
              className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm cursor-pointer ${
                decision === d ? "border-accent bg-accent/10" : "border-black/10 dark:border-white/10"
              }`}
            >
              <input type="radio" name="bid-decision" checked={decision === d} onChange={() => setDecision(d)} />
              {CRM_BID_DECISION_LABELS[d]}
            </label>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="bid-note">
          {decision === "no_bid" ? "Why not bid?" : "Note"}
        </label>
        <textarea
          id="bid-note"
          className={`${inputClass} min-h-[60px]`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={decision === "no_bid" ? "e.g. specs favour a competitor; bond too large for the value" : "Optional"}
          maxLength={2000}
        />
      </div>
      {decision === "no_bid" && isOpen && (
        <p className="text-xs text-amber-700 dark:text-amber-300">No bid closes this opportunity as Lost, with this reason.</p>
      )}

      <FormError message={error} />

      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={onClose}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
          >
            Cancel
          </button>
        </span>
        <span className="btn-glow inline-block">
          <button type="submit" disabled={saving} className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50">
            <BusyLabel busy={saving} label="Saving...">
              Save decision
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
