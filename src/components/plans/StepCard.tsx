"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import type { StepRow } from "@/lib/planSteps";
import {
  STEP_STATUS_LABELS,
  STEP_STATUS_BADGE_CLASS,
  prerequisitesSatisfied,
  doneBlockedMessage,
  type StepStatus,
} from "@/lib/planDisplay";
import { isDeliverableGateSatisfied } from "@/lib/planDeliverablesDisplay";
import { formatMuscatDateTime } from "@/lib/time";
import { canEditMinutesInStatus, doneStatusFor, isDoneStatus, statusDeniedMessage, statusesFor } from "@/lib/itemStatus";
import DeliverableUploadWidget from "@/components/plans/DeliverableUploadWidget";
import MinutesOfMeetingForm from "@/components/plans/MinutesOfMeetingForm";

export default function StepCard({
  step,
  allSteps,
  readOnly = false,
  statusChoices,
  canFill,
  onEdit,
  onStatusChange,
}: {
  step: StepRow;
  allSteps: StepRow[];
  // A shared, non-Admin-level viewer (Phase 4) sees the same step info but
  // can't edit it, change its status, or fill in deliverables/minutes —
  // all of that stays Admin-level-only server-side too, this just avoids
  // showing controls that would 403 on click.
  readOnly?: boolean;
  // The statuses this viewer may move the step to (lib/itemStatus.ts) — no
  // longer Admin-only: the assignee, the people above them and a meeting's
  // organizer/attendees too. Empty = no status buttons.
  statusChoices: readonly StepStatus[];
  // May this viewer fill in the minutes / deliverables (canFillWork,
  // lib/itemStatus.ts) — no longer Admin-only since 0.4.74.
  canFill: boolean;
  onEdit: () => void;
  onStatusChange: (status: StepStatus) => Promise<string | null>;
}) {
  const router = useAppRouter();
  const [pendingStatus, setPendingStatus] = useState<StepStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const prerequisiteSteps = allSteps.filter((s) => step.prerequisite_step_ids.includes(s.id));
  const prerequisiteUnmet = !prerequisitesSatisfied(prerequisiteSteps);
  // The same deliverable rule the server applies (lib/planDeliverablesDisplay.ts)
  // — only used to disable/explain Done up front; the server decides.
  const deliverableIncomplete = !isDeliverableGateSatisfied({ ...step, type: step.step_type });
  const doneDisabledReason =
    isDoneStatus(step.status)
      ? null
      : prerequisiteUnmet
      ? "Waiting on a prerequisite step"
      : deliverableIncomplete
      ? doneBlockedMessage("deliverable_incomplete", step.step_type)
      : null;

  const hasDeliverableSection = step.requires_deliverable && step.deliverable_defs.length > 0;
  // A meeting's minutes open only while it's Attending Now or Attended (0.5.0).
  const isMeeting = step.step_type === "meeting";
  const minutesOpen = isMeeting && canEditMinutesInStatus(step.status);
  const hasMomSection = minutesOpen;
  const doneStatus = doneStatusFor(step.step_type);

  async function handleStatusClick(status: StepStatus) {
    if (status === step.status) return;
    setStatusError(null);
    setPendingStatus(status);
    const error = await onStatusChange(status);
    if (error) setStatusError(error);
    setPendingStatus(null);
  }

  return (
    <div className="rounded-xl border border-black/5 dark:border-white/10 p-3 bg-white dark:bg-neutral-900">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wide font-medium text-black/40 dark:text-white/40">
              {step.step_type === "task" ? "Task" : "Meeting"}
            </span>
            <span className={`text-[10px] rounded-full px-2 py-0.5 font-medium ${STEP_STATUS_BADGE_CLASS[step.status]}`}>
              {STEP_STATUS_LABELS[step.status]}
            </span>
            {step.requires_deliverable && (
              <span className="text-[10px] rounded-full px-2 py-0.5 font-medium bg-black/5 dark:bg-white/10 text-black/50 dark:text-white/50">
                Needs deliverable
              </span>
            )}
          </div>
          <div className="text-sm font-medium truncate mt-0.5">{step.title}</div>
          <div className="text-xs text-black/50 dark:text-white/50 mt-0.5">
            {step.step_type === "task" && step.end_at
              ? `Due ${formatMuscatDateTime(new Date(step.end_at))}`
              : formatMuscatDateTime(new Date(step.start_at))}
            {step.step_type === "task"
              ? step.assignee_username
                ? ` · ${step.assignee_username}`
                : " · Unassigned"
              : step.attendees.length > 0
              ? ` · Attendees: ${step.attendees.map((a) => a.username).join(", ")}`
              : " · No attendees"}
          </div>
          {step.description && (
            <div className="text-xs text-black/50 dark:text-white/50 mt-1.5 whitespace-pre-wrap">{step.description}</div>
          )}
          {prerequisiteSteps.length > 0 && (
            <div className="text-xs text-black/40 dark:text-white/40 mt-1.5">
              Waits on: {prerequisiteSteps.map((s) => s.title).join(", ")}
            </div>
          )}
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={onEdit}
            className="text-xs text-black/40 dark:text-white/40 hover:text-accent shrink-0"
          >
            Edit
          </button>
        )}
      </div>

      {(statusChoices.length > 0 || canFill) && (
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          {statusChoices.length > 0 && statusesFor(step.step_type).map((s) => {
            const notAllowed = !statusChoices.includes(s);
            const gated = s === doneStatus && doneDisabledReason !== null;
            const disabled = notAllowed || gated;
            const reason = notAllowed
              ? statusDeniedMessage(
                  { type: step.step_type, status: step.status, assignee_id: step.assignee_id, created_by: step.created_by, attendees: step.attendees },
                  s
                )
              : gated
              ? doneDisabledReason ?? undefined
              : undefined;
            return (
              <button
                key={s}
                type="button"
                disabled={disabled || pendingStatus !== null}
                title={reason}
                onClick={() => handleStatusClick(s)}
                className={`rounded-full text-xs font-medium px-2.5 py-1 border transition-colors disabled:opacity-40 ${
                  step.status === s
                    ? "bg-accent text-ink border-accent"
                    : "border-black/10 dark:border-white/10 text-black/50 dark:text-white/50 hover:bg-black/[0.03] dark:hover:bg-white/5"
                }`}
              >
                {STEP_STATUS_LABELS[s]}
              </button>
            );
          })}

          {canFill && (hasDeliverableSection || hasMomSection) && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-xs text-accent dark:text-blue-300 hover:underline ml-auto"
            >
              {expanded ? "Hide" : "Fill in"} {hasMomSection ? "minutes" : "deliverables"}
            </button>
          )}
        </div>
      )}
      {statusError && <p className="text-xs text-red-600 dark:text-red-400 mt-1.5">{statusError}</p>}
      {canFill && isMeeting && !minutesOpen && (
        <p className="text-xs text-black/40 dark:text-white/40 mt-1.5">
          Minutes of Meeting can be written once it&rsquo;s Attending Now or Attended.
        </p>
      )}

      {canFill && expanded && (
        <div className="mt-3 space-y-2 border-t border-black/5 dark:border-white/10 pt-3">
          {hasMomSection && (
            <MinutesOfMeetingForm eventId={step.event_id} mom={step.minutes_of_meeting} onSaved={() => router.refresh("Minutes saved")} />
          )}
          {step.deliverable_defs.map((def) => (
            <DeliverableUploadWidget key={def.id} eventId={step.event_id} def={def} onChanged={() => router.refresh("Deliverable saved")} />
          ))}
        </div>
      )}
    </div>
  );
}
