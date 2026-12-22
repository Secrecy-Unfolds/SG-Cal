"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { FormError } from "@/components/FormError";
import { useAppRouter } from "@/components/useAppRouter";
import type { CrmOpportunityRow } from "@/lib/crm";
import { CRM_STAGES, CRM_STAGE_LABELS, type CrmStage } from "@/lib/crmDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent [color-scheme:light] dark:[color-scheme:dark]";

// "Move to" on a pipeline card (0.5.114): picks the next stage; Lost first
// asks why. The probability takes the new stage's default.
export default function CrmMoveStage({ opportunity }: { opportunity: CrmOpportunityRow }) {
  const router = useAppRouter();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askingWhy, setAskingWhy] = useState(false);
  const [reason, setReason] = useState("");

  async function move(stage: CrmStage, lostReason = ""): Promise<boolean> {
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/opportunities/${opportunity.id}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage, lostReason }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't move it");
        return false;
      }
      router.refresh(`Moved to ${CRM_STAGE_LABELS[stage]}`);
      return true;
    } catch {
      setError("Network error — check your connection and try again.");
      return false;
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <select
        aria-label={`Move ${opportunity.name} to`}
        className="w-full rounded-md border border-black/10 dark:border-white/10 bg-transparent px-2 py-1 text-xs [color-scheme:light] dark:[color-scheme:dark]"
        value=""
        disabled={working}
        onChange={(e) => {
          const stage = e.target.value as CrmStage;
          if (!stage) return;
          if (stage === "lost") {
            setReason("");
            setError(null);
            setAskingWhy(true);
          } else {
            move(stage);
          }
        }}
      >
        <option value="">{working ? "Moving…" : "Move to…"}</option>
        {CRM_STAGES.filter((s) => s !== opportunity.stage).map((s) => (
          <option key={s} value={s}>
            {CRM_STAGE_LABELS[s]}
          </option>
        ))}
      </select>
      {error && !askingWhy && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{error}</p>}
      <AnimatePresence>
        {askingWhy && (
          <ModalShell
            onClose={() => !working && setAskingWhy(false)}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!reason.trim()) {
                setError("Say why it was lost");
                return;
              }
              if (await move("lost", reason)) setAskingWhy(false);
            }}
            width="max-w-sm"
            layer="z-[60]"
          >
            <h2 className="text-lg font-heading font-semibold uppercase tracking-wide">Mark as lost</h2>
            <p className="text-sm text-black/60 dark:text-white/60">&quot;{opportunity.name}&quot; with {opportunity.customer_name}.</p>
            <div className="space-y-1">
              <label className="text-sm font-medium" htmlFor={`lost-${opportunity.id}`}>
                Why was it lost?
              </label>
              <input
                id={`lost-${opportunity.id}`}
                className={inputClass}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. price; budget moved to next year"
                maxLength={1000}
                autoFocus
              />
            </div>
            <FormError message={error} />
            <div className="flex justify-end gap-2 pt-2">
              <span className="btn-glow inline-block">
                <button
                  type="button"
                  onClick={() => setAskingWhy(false)}
                  disabled={working}
                  className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-50"
                >
                  Cancel
                </button>
              </span>
              <span className="btn-glow-red inline-block">
                <button type="submit" disabled={working} className="btn-skew px-4 py-2 text-sm font-medium bg-red-600 text-white disabled:opacity-50">
                  <BusyLabel busy={working} label="Saving...">
                    Mark as lost
                  </BusyLabel>
                </button>
              </span>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>
    </>
  );
}
