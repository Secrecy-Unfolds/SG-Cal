"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import { HudFrame } from "@/components/hud/HudFrame";
import ModalShell from "@/components/ModalShell";
import BusyLabel from "@/components/hud/BusyLabel";
import ConfirmModal from "@/components/ConfirmModal";
import { FormError } from "@/components/FormError";
import { useSaveKey } from "@/components/useSaveKey";
import { useAppRouter } from "@/components/useAppRouter";
import { followUpDateLabel } from "@/components/relations/InteractionsCard";
import type { ObligationRow } from "@/lib/relationObligations";
import type { OwnerOption } from "@/lib/relations";
import {
  FOLLOW_UP_STATE_CLASS,
  FOLLOW_UP_STATE_LABELS,
  OBLIGATION_KINDS,
  OBLIGATION_KIND_LABELS,
  followUpState,
  type ObligationKind,
} from "@/lib/relationsDisplay";

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";

export type TieOption = { value: string; label: string };

// What we owe an investor or a government body (0.5.103): reports,
// milestones and conditions, each with a due date and an owner, reminded a
// week ahead and on the day until marked done.
export default function ObligationsCard({
  orgId,
  obligations,
  owners,
  canEdit,
  today,
  tieOptions,
  fixedRequestId,
  title = "Obligations",
}: {
  orgId: number;
  obligations: ObligationRow[];
  owners: OwnerOption[];
  canEdit: boolean;
  today: string;
  // What one can be tied to: "r:<request id>" or "f:<round place id>".
  tieOptions: TieOption[];
  // On a request's page: new ones are tied to it.
  fixedRequestId?: number;
  title?: string;
}) {
  const router = useAppRouter();
  const [editing, setEditing] = useState<ObligationRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<ObligationRow | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function markDone(b: ObligationRow, done: boolean) {
    setBusyId(b.id);
    setError(null);
    try {
      const res = await fetch(`/api/relations/obligations/${b.id}/done`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't update it");
        return;
      }
      router.refresh(done ? "Marked done" : "Open again", done ? "success" : "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch(`/api/relations/obligations/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't delete it");
        return;
      }
      setDeleting(null);
      router.refresh("Obligation deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide">
          {title} ({obligations.filter((b) => !b.done_at).length} open)
        </h2>
        {canEdit && (
          <button type="button" onClick={() => setEditing("new")} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + Add
          </button>
        )}
      </div>
      <p className="text-xs text-black/50 dark:text-white/50 mb-3">Reports, milestones and conditions we owe in return. Each owner is emailed a week ahead and on the day.</p>
      {error && !deleting && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}
      {obligations.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">Nothing owed.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {obligations.map((b) => {
            const state = b.due_on ? followUpState(b.due_on, b.done_at !== null, today) : b.done_at ? "done" : null;
            return (
              <li key={b.id} className="py-2.5 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className={`text-sm font-medium ${b.done_at ? "line-through text-black/40 dark:text-white/40" : ""}`}>{b.title}</div>
                  <div className="text-xs text-black/50 dark:text-white/50">
                    {OBLIGATION_KIND_LABELS[b.kind]}
                    {b.request_title && ` · ${b.request_title}`}
                    {b.round_name && ` · ${b.round_name} round`}
                    {` · ${b.for_name ?? "no one"}`}
                  </div>
                  {b.details && <p className="text-xs text-black/60 dark:text-white/60 mt-1 whitespace-pre-wrap">{b.details}</p>}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {state && (
                    <span className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[state]}`}>
                      {state === "done" ? `Done${b.done_by_name ? ` · ${b.done_by_name}` : ""}` : `${FOLLOW_UP_STATE_LABELS[state]} · ${followUpDateLabel(b.due_on!)}`}
                    </span>
                  )}
                  {!b.due_on && !b.done_at && <span className="text-xs text-black/40 dark:text-white/40">No due date</span>}
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => markDone(b, !b.done_at)}
                        className="text-xs text-accent dark:text-blue-300 hover:underline disabled:opacity-50"
                      >
                        {b.done_at ? "Reopen" : "Mark done"}
                      </button>
                      <button type="button" onClick={() => setEditing(b)} className="text-xs text-accent hover:underline">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setDeleting(b);
                        }}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AnimatePresence>
        {editing && (
          <ObligationFormModal
            orgId={orgId}
            obligation={editing === "new" ? undefined : editing}
            owners={owners}
            tieOptions={tieOptions}
            fixedRequestId={fixedRequestId}
            onClose={() => setEditing(null)}
            onSaved={() => {
              const wasNew = editing === "new";
              setEditing(null);
              router.refresh(wasNew ? "Obligation added" : "Obligation saved");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete obligation"
            message={`Delete "${deleting.title}"? Its reminders stop.`}
            confirmLabel="Delete"
            loading={working}
            error={error}
            onConfirm={handleDelete}
            onCancel={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </HudFrame>
  );
}

function ObligationFormModal({
  orgId,
  obligation,
  owners,
  tieOptions,
  fixedRequestId,
  onClose,
  onSaved,
}: {
  orgId: number;
  obligation?: ObligationRow;
  owners: OwnerOption[];
  tieOptions: TieOption[];
  fixedRequestId?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveKey = useSaveKey();
  const startTie = obligation
    ? obligation.request_id
      ? `r:${obligation.request_id}`
      : obligation.round_investor_id
        ? `f:${obligation.round_investor_id}`
        : ""
    : fixedRequestId
      ? `r:${fixedRequestId}`
      : "";
  const [kind, setKind] = useState<ObligationKind>(obligation?.kind ?? "report");
  const [title, setTitle] = useState(obligation?.title ?? "");
  const [details, setDetails] = useState(obligation?.details ?? "");
  const [dueOn, setDueOn] = useState(obligation?.due_on ?? "");
  const [ownerId, setOwnerId] = useState(obligation ? String(obligation.owner_id ?? "") : "");
  const [tie, setTie] = useState(startTie);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        kind,
        title: title.trim(),
        details: details.trim(),
        dueOn: dueOn || null,
        ownerId: ownerId ? Number(ownerId) : null,
        requestId: tie.startsWith("r:") ? Number(tie.slice(2)) : null,
        roundInvestorId: tie.startsWith("f:") ? Number(tie.slice(2)) : null,
      };
      const res = await saveKey.send(
        obligation ? `/api/relations/obligations/${obligation.id}` : `/api/relations/orgs/${orgId}/obligations`,
        obligation ? "PATCH" : "POST",
        body
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to save");
        return;
      }
      onSaved();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit}>
      <div className="flex items-center justify-between">
        <h2 className="font-heading font-semibold text-lg uppercase tracking-wide">{obligation ? "Edit obligation" : "New obligation"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
        >
          ✕
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-sm font-medium">Kind</label>
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as ObligationKind)}>
            {OBLIGATION_KINDS.map((k) => (
              <option key={k} value={k}>
                {OBLIGATION_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Due on</label>
          <input type="date" className={inputClass} value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">What&apos;s owed</label>
        <input
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Quarterly progress report; prototype sea trial"
          autoFocus
          required
          maxLength={200}
        />
      </div>
      {tieOptions.length > 0 && (
        <div className="space-y-1">
          <label className="text-sm font-medium">For</label>
          <select className={inputClass} value={tie} onChange={(e) => setTie(e.target.value)}>
            <option value="">The relationship in general</option>
            {tieOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="space-y-1">
        <label className="text-sm font-medium">Owner</label>
        <select className={inputClass} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">The relationship owner</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">Details</label>
        <textarea className={`${inputClass} min-h-[70px]`} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={5000} />
      </div>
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
              Save
            </BusyLabel>
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
