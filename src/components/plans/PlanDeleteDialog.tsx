"use client";

import { useEffect, useState } from "react";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import { HudLoader } from "@/components/hud/Spinner";
import { FormError } from "@/components/FormError";
import {
  isPlanDeleteConfirmed,
  planDeleteMessage,
  planDeleteTitle,
  type PlanDeleteSummary,
  type PlanDeleteTarget,
} from "@/lib/planDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

// The one delete dialog for Plans & Strategy (0.5.112): the list cards, the
// page buttons and the Edit dialogs all open this. The user (2026-12-15)
// asked that nothing here can be deleted by mistake: it counts what goes
// with it, then Delete stays off until the exact name is typed and, when
// steps go too, their number.
export default function PlanDeleteDialog({
  id,
  target,
  onDeleted,
  onCancel,
}: {
  id: number;
  target: PlanDeleteTarget;
  onDeleted: () => void;
  onCancel: () => void;
}) {
  const base = target.kind === "milestone" ? `/api/plans/milestones/${id}` : `/api/plans/${id}`;
  const [summary, setSummary] = useState<PlanDeleteSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typedName, setTypedName] = useState("");
  const [typedSteps, setTypedSteps] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${base}/delete-summary`);
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setLoadError(data.error ?? "Couldn't count what goes with it");
        else setSummary(data.summary);
      } catch {
        if (!cancelled) setLoadError("Network error — check your connection and try again.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [base]);

  const confirmed = !!summary && isPlanDeleteConfirmed({ name: typedName, steps: typedSteps }, target, summary);

  async function handleDelete() {
    if (!confirmed) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(base, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Failed to delete");
        return;
      }
      onDeleted();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <ModalShell
      onClose={() => {
        if (!deleting) onCancel();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        handleDelete();
      }}
      width="max-w-md"
      layer="z-[60]"
    >
      <h2 className="text-lg font-heading font-semibold uppercase tracking-wide">{planDeleteTitle(target)}</h2>
      {loadError ? (
        <FormError message={loadError} />
      ) : !summary ? (
        <HudLoader label="Counting" />
      ) : (
        <>
          <p className="text-sm text-black/60 dark:text-white/60">{planDeleteMessage(target, summary)}</p>
          <div className="space-y-1">
            <label htmlFor="plan-delete-name" className="text-sm font-medium">
              Type the name to confirm: <span className="font-semibold select-all">{target.name}</span>
            </label>
            <input
              id="plan-delete-name"
              className={inputClass}
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </div>
          {summary.steps > 0 && (
            <div className="space-y-1">
              <label htmlFor="plan-delete-steps" className="text-sm font-medium">
                How many steps does this delete?
              </label>
              <input
                id="plan-delete-steps"
                className={inputClass}
                value={typedSteps}
                onChange={(e) => setTypedSteps(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
              />
            </div>
          )}
        </>
      )}
      <FormError message={error} />
      <div className="flex justify-end gap-2 pt-2">
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5 disabled:opacity-50"
          >
            Cancel
          </button>
        </span>
        <span className="btn-glow-red inline-block">
          <button
            type="submit"
            disabled={!confirmed || deleting}
            className="btn-skew px-4 py-2 text-sm font-medium bg-red-600 text-white disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <BusyLabel busy={deleting} label="Deleting...">
              Delete
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
