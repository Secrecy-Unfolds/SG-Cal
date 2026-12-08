"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { EventItem } from "@/components/ItemFormModal";
import {
  canEditEvent,
  eventBadgeClass,
  eventTypeLabel,
  formatEventWhen,
  type CurrentUser,
  type EventWorkView,
} from "@/lib/eventDisplay";
import {
  canEditMinutesInStatus,
  canFillWork,
  doneStatusFor,
  isFinishedStatus,
  ITEM_STATUS_LABELS,
  statusChoicesFor,
  statusDeniedMessage,
  type ItemStatus,
} from "@/lib/itemStatus";
import { isDeliverableDefFilled, isDeliverableGateSatisfied } from "@/lib/planDeliverablesDisplay";
import { isMinutesOfMeetingFilled } from "@/lib/planMinutesOfMeetingDisplay";
import { doneBlockedMessage } from "@/lib/planDisplay";
import ModalShell from "@/components/ModalShell";
import StatusButtons from "@/components/StatusButtons";
import { FormError } from "@/components/FormError";
import MinutesOfMeetingForm from "@/components/plans/MinutesOfMeetingForm";
import DeliverableUploadWidget from "@/components/plans/DeliverableUploadWidget";
import { HudLoader } from "@/components/hud/Spinner";
import { fileHref } from "@/lib/storedFiles";

export default function EventViewModal({
  event,
  currentUser,
  subordinateIds,
  onClose,
  onEdit,
  onStatusChanged,
}: {
  event: EventItem;
  currentUser: CurrentUser | null;
  // Everyone below the viewer — whose tasks they may finish (lib/itemStatus.ts).
  subordinateIds: ReadonlySet<number>;
  onClose: () => void;
  // Hands the loaded work on, so the edit form can show existing deliverables.
  onEdit: (work: EventWorkView | null) => void;
  onStatusChanged: () => void;
}) {
  const editable = canEditEvent(currentUser, event);
  // Status changes right here (PATCH .../status), not only through Edit: a
  // manager approving a report's task may change its status but not edit it.
  const [status, setStatus] = useState<ItemStatus>(event.status);
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const item = { ...event, status };
  const actor = currentUser ? { uid: currentUser.uid, isAdmin: currentUser.role !== "user" } : null;
  const choices = actor ? statusChoicesFor(actor, item, subordinateIds) : [];

  // The item's minutes/deliverables and plan (0.4.74) — not in the month
  // list, so loaded when the view opens.
  const [work, setWork] = useState<EventWorkView | null>(null);
  const [workError, setWorkError] = useState<string | null>(null);
  const loadWork = useCallback(async () => {
    setWorkError(null);
    try {
      const res = await fetch(`/api/events/${event.id}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWorkError(data.error ?? "Couldn't load this item's minutes and deliverables");
        return;
      }
      setWork(data.work ?? null);
    } catch {
      setWorkError("Network error — check your connection and try again.");
    }
  }, [event.id]);
  useEffect(() => {
    loadWork();
  }, [loadWork]);

  const canFill = actor ? canFillWork(actor, event) : false;
  // Done waits for the required work (the server checks too — and, for a
  // Strategy step, its prerequisites).
  const workBlocksDone = !!work && !isDeliverableGateSatisfied({ ...event, ...work });
  // A Strategy step also waits for its prerequisites (as on the plan page).
  const prerequisites = work?.step?.prerequisites ?? [];
  const prerequisiteBlocksDone = prerequisites.some((p) => !isFinishedStatus(p.status));
  const doneBlockedReason = prerequisiteBlocksDone
    ? doneBlockedMessage("prerequisite_unmet", event.type)
    : workBlocksDone
    ? doneBlockedMessage("deliverable_incomplete", event.type)
    : null;
  // A task's Done / a meeting's Attended.
  const doneStatus = doneStatusFor(event.type);
  const shownChoices = doneBlockedReason ? choices.filter((s) => s !== doneStatus) : choices;
  // Minutes only while the meeting is happening or after (0.5.0).
  const minutesOpen = canEditMinutesInStatus(status);

  async function pickStatus(next: ItemStatus) {
    if (next === status) return;
    setSavingStatus(true);
    setStatusError(null);
    try {
      const res = await fetch(`/api/events/${event.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusError(data.error ?? "Couldn't change the status");
        return;
      }
      setStatus(next);
      onStatusChanged();
    } catch {
      setStatusError("Network error — check your connection and try again.");
    } finally {
      setSavingStatus(false);
    }
  }

  const defs = work?.deliverable_defs ?? [];
  const mom = work?.minutes_of_meeting ?? null;

  return (
    <ModalShell onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span
            className={`inline-block text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 mb-2 ${eventBadgeClass(
              item
            )}`}
          >
            {eventTypeLabel(event)}
          </span>
          <h2 className="text-lg font-heading font-semibold uppercase tracking-wide leading-snug break-words">{event.title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70 shrink-0"
        >
          ✕
        </button>
      </div>

      <div className="text-sm text-black/70 dark:text-white/70">{formatEventWhen(event)}</div>

      {work?.step && (
        <div className="text-xs text-black/50 dark:text-white/50 space-y-0.5">
          <div>
            Step in{" "}
            <Link href={`/plans/${work.step.plan_id}`} className="text-accent dark:text-blue-300 hover:underline">
              {work.step.plan_name}
            </Link>
          </div>
          {prerequisites.length > 0 && (
            <div>
              Waits on:{" "}
              {prerequisites.map((p, i) => (
                <span key={i}>
                  {i > 0 && ", "}
                  {p.title} <span className="text-black/30 dark:text-white/30">({ITEM_STATUS_LABELS[p.status]})</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {event.type === "task" && (
        <div className="text-xs text-black/50 dark:text-white/50">Assigned to {event.assignee_username ?? "nobody yet"}</div>
      )}

      <div className="space-y-1.5">
        <StatusButtons
          type={event.type}
          value={status}
          choices={shownChoices}
          busy={savingStatus}
          onPick={pickStatus}
          deniedTitle={(s) =>
            s === doneStatus && doneBlockedReason && choices.includes(doneStatus) ? doneBlockedReason : statusDeniedMessage(item, s)
          }
          readOnlyNote={
            event.type === "task"
              ? "Only the assignee, someone above them, or an Admin can change this."
              : "Only the organizer, attendees or an Admin can change this."
          }
        />
        {doneBlockedReason && choices.includes(doneStatus) && (
          <p className="text-xs text-black/40 dark:text-white/40">
            {ITEM_STATUS_LABELS[doneStatus]} unlocks once{" "}
            {prerequisiteBlocksDone
              ? "every step this waits on is finished."
              : event.type === "meeting"
              ? "the Minutes of Meeting are filled in (set it to Attending Now to write them)."
              : "every deliverable is filled in."}
          </p>
        )}
        <FormError message={statusError} />
      </div>

      {event.type === "meeting" && event.attendees.length > 0 && (
        <div className="text-xs text-black/50 dark:text-white/50">
          Attendees: {event.attendees.map((a) => a.username).join(", ")}
        </div>
      )}

      {event.description?.trim() && (
        <div className="text-sm text-black/70 dark:text-white/70 whitespace-pre-wrap border-t border-black/5 dark:border-white/10 pt-3">
          {event.description}
        </div>
      )}

      {/* Minutes of Meeting (a meeting) and deliverables — filled by the
          people involved (canFillWork), read-only for anyone else. */}
      {!work && !workError && <HudLoader label="Loading" />}
      <FormError message={workError} />
      {work && (event.type === "meeting" || defs.length > 0 || event.requires_deliverable) && (
        <div className="space-y-2 border-t border-black/5 dark:border-white/10 pt-3">
          {event.requires_deliverable && (
            <span className="inline-block text-[10px] rounded-full px-2 py-0.5 font-medium bg-black/5 dark:bg-white/10 text-black/50 dark:text-white/50">
              {event.type === "meeting" ? "Needs minutes" : "Needs deliverable"}
            </span>
          )}
          {event.type === "meeting" &&
            (canFill && minutesOpen ? (
              <MinutesOfMeetingForm key={mom?.updated_at ? String(mom.updated_at) : "new"} eventId={event.id} mom={mom} onSaved={loadWork} />
            ) : isMinutesOfMeetingFilled(mom) ? (
              <div className="text-xs space-y-1">
                <div className="font-medium">Minutes of Meeting</div>
                <p className="whitespace-pre-wrap text-black/70 dark:text-white/70">{mom!.discussion}</p>
                {mom!.decisions.trim() && <p className="text-black/50 dark:text-white/50">Decisions: {mom!.decisions}</p>}
                {mom!.action_items.trim() && <p className="text-black/50 dark:text-white/50">Action items: {mom!.action_items}</p>}
              </div>
            ) : (
              <p className="text-xs text-black/40 dark:text-white/40">
                No minutes yet.{canFill && !minutesOpen ? " They can be written once the meeting is Attending Now or Attended." : ""}
              </p>
            ))}
          {defs.map((def) =>
            canFill ? (
              <DeliverableUploadWidget key={def.id} eventId={event.id} def={def} onChanged={loadWork} />
            ) : (
              <div key={def.id} className="text-xs flex items-center justify-between gap-2">
                <span>
                  {def.label} <span className="text-black/30 dark:text-white/30">({def.kind})</span>
                </span>
                {def.kind === "text" ? (
                  <span className="text-black/50 dark:text-white/50 truncate">{def.text_value?.trim() || "Not filled yet"}</span>
                ) : def.files[0] ? (
                  <a href={fileHref("deliverable", def.files[0].id)} target="_blank" rel="noreferrer" className="text-accent dark:text-blue-300 hover:underline truncate">
                    {def.files[0].file_name}
                  </a>
                ) : (
                  <span className="text-black/40 dark:text-white/40">{isDeliverableDefFilled(def) ? "Filled" : "Not filled yet"}</span>
                )}
              </div>
            )
          )}
          {event.type === "task" && event.requires_deliverable && defs.length === 0 && (
            <p className="text-xs text-black/40 dark:text-white/40">No deliverables have been defined yet.</p>
          )}
        </div>
      )}

      {event.created_by_username && (
        <div className="text-xs text-black/40 dark:text-white/40">
          Added by {event.created_by_username}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-2">
        {!editable && (
          <span className="text-xs text-black/40 dark:text-white/40 mr-auto">
            Only the assignee or an Admin can edit this
          </span>
        )}
        <span className="btn-glow inline-block">
          <button
            type="button"
            onClick={onClose}
            className="btn-skew px-4 py-2 text-sm border border-black/10 dark:border-white/10 hover:bg-black/[0.03] dark:hover:bg-white/5"
          >
            Close
          </button>
        </span>
        {editable && (
          <span className="btn-glow inline-block">
            <button
              type="button"
              onClick={() => onEdit(work)}
              className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium"
            >
              Edit
            </button>
          </span>
        )}
      </div>
    </ModalShell>
  );
}
