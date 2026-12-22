"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import { CalendarCheck } from "lucide-react";
import { HudFrame } from "@/components/hud/HudFrame";
import ConfirmModal from "@/components/ConfirmModal";
import { useAppRouter } from "@/components/useAppRouter";
import CrmActivityFormModal from "@/components/sales/CrmActivityFormModal";
import type { CrmActivityRow } from "@/lib/crmActivities";
import type { CrmContactRow, CrmOpportunityRow, CrmOwnerOption } from "@/lib/crm";
import { CRM_ACTIVITY_KIND_LABELS } from "@/lib/crmDisplay";
import { FOLLOW_UP_STATE_CLASS, FOLLOW_UP_STATE_LABELS, followUpState } from "@/lib/relationsDisplay";
import { formatMuscatDateOnly, formatMuscatDateTime } from "@/lib/time";

export function crmFollowUpDateLabel(isoDate: string): string {
  return formatMuscatDateOnly(new Date(`${isoDate}T00:00:00+04:00`));
}

// A customer's meetings, calls, emails, demos, site visits, exhibitions and
// notes, newest first, with their follow-ups (0.5.115, part 3).
export default function CrmActivitiesCard({
  customer,
  activities,
  contacts,
  opportunities,
  staff,
  myId,
  today,
  canEdit,
}: {
  customer: { id: number; name: string };
  activities: CrmActivityRow[];
  contacts: CrmContactRow[];
  opportunities: CrmOpportunityRow[];
  staff: CrmOwnerOption[];
  myId: number;
  today: string;
  canEdit: boolean;
}) {
  const router = useAppRouter();
  const [logging, setLogging] = useState(false);
  const [editing, setEditing] = useState<CrmActivityRow | null>(null);
  const [deleting, setDeleting] = useState<CrmActivityRow | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function markFollowUp(a: CrmActivityRow, done: boolean) {
    setBusyId(a.id);
    setError(null);
    try {
      const res = await fetch(`/api/crm/activities/${a.id}/follow-up`, {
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
      const res = await fetch(`/api/crm/activities/${deleting.id}`, { method: "DELETE" });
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
        <h2 className="text-sm font-semibold uppercase tracking-wide">Activities ({activities.length})</h2>
        {canEdit && (
          <button type="button" onClick={() => setLogging(true)} className="text-sm text-accent dark:text-blue-300 hover:underline">
            + Log contact
          </button>
        )}
      </div>
      {error && !deleting && <p className="text-sm text-red-600 dark:text-red-400 mb-2">{error}</p>}

      {activities.length === 0 ? (
        <p className="text-sm text-black/50 dark:text-white/50">Nothing logged yet.</p>
      ) : (
        <ol className="space-y-4">
          {activities.map((a) => {
            const state = a.follow_up_on ? followUpState(a.follow_up_on, a.follow_up_done_at !== null, today) : null;
            return (
              <li key={a.id} className="border-l-2 border-accent/40 pl-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs text-black/50 dark:text-white/50">
                      <span className="font-semibold uppercase tracking-wide text-black/70 dark:text-white/70">
                        {CRM_ACTIVITY_KIND_LABELS[a.kind]}
                      </span>{" "}
                      · {formatMuscatDateTime(new Date(a.happened_at))}
                      {a.duration_minutes ? ` · ${a.duration_minutes} min` : ""}
                      {a.calendar_event_id !== null && (
                        <span className="inline-flex items-center gap-1 ml-2 text-accent dark:text-blue-300">
                          <CalendarCheck size={12} /> On the Calendar
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-medium mt-0.5">{a.subject}</div>
                    {a.opportunity_name && (
                      <div className="text-xs text-black/50 dark:text-white/50">Opportunity: {a.opportunity_name}</div>
                    )}
                  </div>
                  {canEdit && (
                    <div className="shrink-0 flex gap-3">
                      <button type="button" onClick={() => setEditing(a)} className="text-xs text-accent hover:underline">
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setDeleting(a);
                        }}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
                {(a.users.length > 0 || a.contacts.length > 0) && (
                  <div className="text-xs text-black/60 dark:text-white/60 mt-1">
                    {a.users.length > 0 && <>Ours: {a.users.map((u) => u.name).join(", ")}</>}
                    {a.users.length > 0 && a.contacts.length > 0 && " · "}
                    {a.contacts.length > 0 && <>Theirs: {a.contacts.map((c) => c.name).join(", ")}</>}
                  </div>
                )}
                {a.notes && <p className="text-sm whitespace-pre-wrap mt-2">{a.notes}</p>}
                {(a.next_step || a.follow_up_on) && (
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-sm">
                    {a.next_step && (
                      <span>
                        <span className="text-black/50 dark:text-white/50">Next step:</span> {a.next_step}
                      </span>
                    )}
                    {a.follow_up_on && state && (
                      <>
                        <span className={`px-2 py-0.5 rounded-full text-xs ${FOLLOW_UP_STATE_CLASS[state]}`}>
                          {state === "done"
                            ? `Followed up${a.follow_up_done_by_name ? ` by ${a.follow_up_done_by_name}` : ""}`
                            : `${FOLLOW_UP_STATE_LABELS[state]} · ${crmFollowUpDateLabel(a.follow_up_on)}`}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={busyId === a.id}
                            onClick={() => markFollowUp(a, state !== "done")}
                            className="text-xs text-accent dark:text-blue-300 hover:underline disabled:opacity-50"
                          >
                            {state === "done" ? "Reopen" : "Mark done"}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
                <div className="text-[11px] text-black/40 dark:text-white/40 mt-1">Logged by {a.created_by_name ?? "a removed account"}</div>
              </li>
            );
          })}
        </ol>
      )}

      <AnimatePresence>
        {(logging || editing) && (
          <CrmActivityFormModal
            customerId={customer.id}
            customerName={customer.name}
            activity={editing ?? undefined}
            staff={staff}
            contacts={contacts}
            opportunities={opportunities}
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
