"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import { CalendarCheck } from "lucide-react";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import InteractionFormModal from "@/components/relations/InteractionFormModal";
import type { InteractionRow } from "@/lib/relationInteractions";
import type { OwnerOption, RelationContactRow } from "@/lib/relations";
import {
  FOLLOW_UP_STATE_CLASS,
  FOLLOW_UP_STATE_LABELS,
  INTERACTION_KIND_LABELS,
  followUpState,
} from "@/lib/relationsDisplay";
import { formatMuscatDateOnly, formatMuscatDateTime } from "@/lib/time";

export function followUpDateLabel(isoDate: string): string {
  return formatMuscatDateOnly(new Date(`${isoDate}T00:00:00+04:00`));
}

// An investor's or government body's meetings, calls, emails, visits,
// documents sent and notes, newest first, with their follow-ups (0.5.101).
export default function InteractionsCard({
  orgId,
  orgName,
  interactions,
  contacts,
  staff,
  myId,
  today,
  canEdit,
}: {
  orgId: number;
  orgName: string;
  interactions: InteractionRow[];
  contacts: RelationContactRow[];
  staff: OwnerOption[];
  myId: number;
  today: string;
  canEdit: boolean;
}) {
  const router = useAppRouter();
  const [logging, setLogging] = useState(false);
  const [editing, setEditing] = useState<InteractionRow | null>(null);
  const [deleting, setDeleting] = useState<InteractionRow | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function markFollowUp(i: InteractionRow, done: boolean) {
    setBusyId(i.id);
    setError(null);
    try {
      const res = await fetch(`/api/relations/interactions/${i.id}/follow-up`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't update the follow-up");
        return;
      }
      router.refresh(done ? "Follow-up done" : "Follow-up open again", done ? "success" : "neutral");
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
      const res = await fetch(`/api/relations/interactions/${deleting.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't delete it");
        return;
      }
      setDeleting(null);
      router.refresh("Entry deleted", "neutral");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setWorking(false);
    }
  }

  function saved(message: string) {
    return (calendarFailed: boolean) => {
      setLogging(false);
      setEditing(null);
      router.refresh(calendarFailed ? `${message}, but the Calendar couldn't be updated` : message, calendarFailed ? "neutral" : "success");
    };
  }

  return (
    <HudFrame corners="tl-br" className="bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 rounded-xl p-5 mt-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide">Meetings &amp; notes ({interactions.length})</h2>
        {canEdit && (
          <button type="button" onClick={() => setLogging(true)} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + Log contact
          </button>
        )}
      </div>
      {error && !deleting && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}

      {interactions.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">Nothing logged yet.</p>
      ) : (
        <ol className="space-y-4">
          {interactions.map((i) => {
            const state = i.follow_up_on ? followUpState(i.follow_up_on, i.follow_up_done_at !== null, today) : null;
            return (
              <li key={i.id} className="border-l-2 border-accent/40 pl-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs text-black/50 dark:text-white/50">
                      <span className="font-semibold uppercase tracking-wide text-black/70 dark:text-white/70">
                        {INTERACTION_KIND_LABELS[i.kind]}
                      </span>{" "}
                      · {formatMuscatDateTime(new Date(i.happened_at))}
                      {i.duration_minutes ? ` · ${i.duration_minutes} min` : ""}
                      {i.calendar_event_id !== null && (
                        <span className="inline-flex items-center gap-1 ml-2 text-accent dark:text-blue-300">
                          <CalendarCheck size={12} /> On the Calendar
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-medium mt-0.5">{i.subject}</div>
                  </div>
                  {canEdit && (
                    <div className="shrink-0 flex gap-3">
                      <button type="button" onClick={() => setEditing(i)} className="text-xs text-accent hover:underline">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setDeleting(i);
                        }}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
                {(i.users.length > 0 || i.contacts.length > 0) && (
                  <div className="text-xs text-black/60 dark:text-white/60 mt-1">
                    {i.users.length > 0 && <>Ours: {i.users.map((u) => u.name).join(", ")}</>}
                    {i.users.length > 0 && i.contacts.length > 0 && " · "}
                    {i.contacts.length > 0 && <>Theirs: {i.contacts.map((c) => c.name).join(", ")}</>}
                  </div>
                )}
                {i.notes && <p className="text-sm whitespace-pre-wrap mt-2">{i.notes}</p>}
                {(i.next_step || i.follow_up_on) && (
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-sm">
                    {i.next_step && (
                      <span>
                        <span className="text-black/50 dark:text-white/50">Next step:</span> {i.next_step}
                      </span>
                    )}
                    {i.follow_up_on && state && (
                      <>
                        <span className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[state]}`}>
                          {state === "done"
                            ? `Followed up${i.follow_up_done_by_name ? ` by ${i.follow_up_done_by_name}` : ""}`
                            : `${FOLLOW_UP_STATE_LABELS[state]} · ${followUpDateLabel(i.follow_up_on)}`}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={busyId === i.id}
                            onClick={() => markFollowUp(i, state !== "done")}
                            className="text-xs text-accent dark:text-blue-300 hover:underline disabled:opacity-50"
                          >
                            {state === "done" ? "Reopen" : "Mark done"}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
                <div className="text-[11px] text-black/40 dark:text-white/40 mt-1">Logged by {i.created_by_name ?? "a removed account"}</div>
              </li>
            );
          })}
        </ol>
      )}

      <AnimatePresence>
        {(logging || editing) && (
          <InteractionFormModal
            orgId={orgId}
            orgName={orgName}
            interaction={editing ?? undefined}
            staff={staff}
            contacts={contacts}
            myId={myId}
            onClose={() => {
              setLogging(false);
              setEditing(null);
            }}
            onSaved={saved(editing ? "Entry saved" : "Contact logged")}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleting && (
          <ConfirmModal
            title="Delete entry"
            message={`Delete "${deleting.subject}"${deleting.follow_up_on ? " and its follow-up" : ""}?${
              deleting.calendar_event_id !== null ? " Its Calendar meeting stays: delete it there if it's cancelled." : ""
            }`}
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
