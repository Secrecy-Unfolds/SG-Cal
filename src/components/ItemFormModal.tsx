"use client";

import { useEffect, useState } from "react";
import ConfirmModal from "@/components/ConfirmModal";
import { muscatInputToUTC, toMuscatDateInput, toMuscatTimeInput } from "@/lib/time";
import type { TaskStatus, EventWorkView } from "@/lib/eventDisplay";
import { ITEM_STATUS_LABELS, initialItemStatus, statusChoicesFor, statusDeniedMessage, type StatusItem } from "@/lib/itemStatus";
import type { DeliverableDefRow } from "@/lib/planDeliverablesDisplay";
import { defaultStartDate, startBeforeFloorMessage, type StartFloor } from "@/lib/planTiming";
import type { StepRow } from "@/lib/planSteps";
import StatusButtons from "@/components/StatusButtons";
import DeliverableRequirementEditor, { type NewDeliverableDef } from "@/components/DeliverableRequirementEditor";
import { FormError } from "@/components/FormError";
import ModalShell from "@/components/ModalShell";
import { AnimatePresence } from "motion/react";
import BusyLabel from "@/components/hud/BusyLabel";
import { SAVE_KEY_HEADER, newSaveKey } from "@/lib/saveKey";

export type EventType = "meeting" | "task";

export type EventAttendee = { id: number; username: string };

export type EventItem = {
  id: number;
  title: string;
  description: string;
  type: EventType;
  is_tentative: boolean;
  start_at: string;
  end_at: string | null;
  created_by: number | null;
  created_by_username: string | null;
  assignee_id: number | null;
  assignee_username: string | null;
  status: TaskStatus;
  attendees: EventAttendee[];
  requires_deliverable: boolean;
};

// Opening the form from a plan: which plan, its other steps (prerequisite
// choices), the earliest date a step there may start, and — when editing —
// the step itself.
export type ItemFormPlanContext = {
  planId: number;
  otherSteps: { id: number; title: string }[];
  startFloor: StartFloor;
  step?: StepRow;
};

type BasicUser = { id: number; username: string };

const inputClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent";
const dateClass =
  "w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-2 py-2 text-sm dark:[color-scheme:dark]";
const optionClass = "bg-white text-ink dark:bg-neutral-900 dark:text-neutral-100";

// Guards against a request hanging forever (e.g. a slow upstream) by
// aborting and surfacing a normal error instead of leaving the UI stuck
// showing "Saving..."/"Deleting..." indefinitely.
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 20000): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

// The one create/edit form for a meeting or task — opened from the calendar
// or from a plan (docs/erp-v5-roadmap.md, "Calendar ↔ Strategy", phase 5,
// 0.4.76; it replaced EventModal and StepFormModal so the two can't drift
// apart again). Everything is shared — type, title, date/time, assignee or
// attendees, what Done waits for, status, "Description / notes" — except:
// - Calendar only: a tentative (date-range) meeting; a plain user assigns a
//   task to themselves or leaves it in the Backlog.
// - Plan only (`plan`): prerequisites, the plan's earliest start date, and
//   a task needs an assignee / a meeting an attendee.
// - A Strategy step opened from the calendar keeps its type, and what Done
//   waits for is set on its plan by an Admin.
export default function ItemFormModal({
  viewer,
  subordinateIds,
  defaultDate,
  defaultType = "meeting",
  event,
  work,
  plan,
  onClose,
  onSaved,
  onDeleted,
}: {
  viewer: { uid: number; isAdmin: boolean };
  // Everyone below the viewer — whose tasks they may finish (lib/itemStatus.ts).
  subordinateIds: ReadonlySet<number>;
  // Calendar: a new item's day/type, or the item being edited plus its
  // loaded work (deliverables, minutes, plan).
  defaultDate?: Date;
  defaultType?: EventType;
  event?: EventItem;
  work?: EventWorkView | null;
  plan?: ItemFormPlanContext;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const inPlan = !!plan;
  const step = plan?.step;
  const isEdit = !!event || !!step;
  // The item being edited, the same shape whichever page opened it.
  const existing = step
    ? {
        id: step.event_id,
        type: step.step_type,
        title: step.title,
        description: step.description,
        is_tentative: false,
        start_at: String(step.start_at),
        end_at: step.end_at ? String(step.end_at) : null,
        assignee_id: step.assignee_id,
        attendees: step.attendees,
        status: step.status,
        requires_deliverable: step.requires_deliverable,
        created_by: step.created_by,
        deliverable_defs: step.deliverable_defs as DeliverableDefRow[],
      }
    : event
    ? { ...event, deliverable_defs: work?.deliverable_defs ?? [] }
    : null;
  // A Strategy step, whether opened from its plan or from the calendar.
  const isStepItem = inPlan || !!work?.step;
  // One key per opened form: a new calendar item sends it as `clientKey`
  // (0.4.70); a new plan step as the save-key header (0.4.83, withSaveKey on
  // POST /api/plans/steps). Replaced after a "may already have been saved".
  const [saveKey, setSaveKey] = useState(newSaveKey);

  const initialStart = existing ? new Date(existing.start_at) : defaultDate ?? new Date();
  const initialEnd = existing?.end_at ? new Date(existing.end_at) : null;
  const startFloor = plan?.startFloor ?? null;

  const [type, setType] = useState<EventType>(existing?.type ?? (inPlan ? "task" : defaultType));
  const [isTentative, setIsTentative] = useState(existing?.is_tentative ?? false);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [date, setDate] = useState(
    existing ? toMuscatDateInput(initialStart) : inPlan ? defaultStartDate(startFloor) : toMuscatDateInput(initialStart)
  );
  const [toDate, setToDate] = useState(
    existing?.is_tentative && initialEnd ? toMuscatDateInput(initialEnd) : toMuscatDateInput(initialStart)
  );
  const [startTime, setStartTime] = useState(toMuscatTimeInput(initialStart));
  const [endTime, setEndTime] = useState(initialEnd ? toMuscatTimeInput(initialEnd) : "");
  const [assigneeId, setAssigneeId] = useState<number | null>(
    existing ? existing.assignee_id : inPlan || viewer.isAdmin ? null : viewer.uid
  );
  const [status, setStatus] = useState<TaskStatus>(
    existing?.status ?? initialItemStatus(existing?.type ?? (inPlan ? "task" : defaultType), assigneeId)
  );
  const [allUsers, setAllUsers] = useState<BasicUser[]>([]);
  const [attendees, setAttendees] = useState<EventAttendee[]>(existing?.attendees ?? []);
  const [attendeeQuery, setAttendeeQuery] = useState("");
  const [prerequisiteIds, setPrerequisiteIds] = useState<number[]>(step?.prerequisite_step_ids ?? []);
  const [requiresDeliverable, setRequiresDeliverable] = useState(existing?.requires_deliverable ?? false);
  const [newDefs, setNewDefs] = useState<NewDeliverableDef[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTask = type === "task";
  // A step's type is part of the plan — it can't flip on edit.
  const typeLocked = isEdit && isStepItem;
  // A Strategy step's requirements belong to its plan — Admins set them on
  // the plan page; the server ignores them from the calendar for anyone else.
  const requirementsLocked = !inPlan && !!work?.step && !viewer.isAdmin;
  // Admin-level picks anyone (plan authoring is Admin-only); a plain user
  // can only take a calendar task themselves (resolveTaskAssignment).
  const canPickAnyAssignee = viewer.isAdmin;
  // Anyone can invite attendees to a meeting they're creating; changing an
  // existing meeting's list is its creator's or an Admin's (canManageAttendees).
  const canManageAttendees = inPlan || !isEdit || viewer.isAdmin || viewer.uid === existing?.created_by;
  // A new plan step starts in Backlog/Pending; its status changes later.
  const showStatus = !(inPlan && !isEdit);
  const selectableSteps = (plan?.otherSteps ?? []).filter((s) => s.id !== step?.id);

  // Which statuses this person may pick — the server checks the same rule
  // (lib/itemStatus.ts) against the item as it is before this save; a new
  // item is checked from where it would start.
  const statusItem: StatusItem = existing ?? {
    type,
    status: initialItemStatus(type, isTask ? assigneeId : null),
    assignee_id: isTask ? assigneeId : null,
    created_by: viewer.uid,
    attendees,
  };
  // Switching an existing plain item to the other type restarts its status
  // on that type's list (the server does this) — nothing to pick meanwhile.
  const typeSwitched = !!existing && existing.type !== type;
  const statusChoices = typeSwitched ? [] : statusChoicesFor(viewer, statusItem, subordinateIds);

  useEffect(() => {
    fetch("/api/users/basic")
      .then((res) => (res.ok ? res.json() : { users: [] }))
      .then((data) => setAllUsers(data.users ?? []))
      .catch(() => setAllUsers([]));
  }, []);

  const attendeeSuggestions = attendeeQuery.trim()
    ? allUsers
        .filter(
          (u) =>
            !attendees.some((a) => a.id === u.id) && u.username.toLowerCase().includes(attendeeQuery.trim().toLowerCase())
        )
        .slice(0, 6)
    : [];

  function addAttendee(u: BasicUser) {
    setAttendees((prev) => [...prev, u]);
    setAttendeeQuery("");
  }

  function removeAttendee(userId: number) {
    setAttendees((prev) => prev.filter((a) => a.id !== userId));
  }

  // A meeting and a task have different status lists (0.5.0), so switching
  // type restarts the status — the server does the same on edit.
  function selectType(next: EventType) {
    if (next === type) return;
    setType(next);
    if (next === "task") setIsTentative(false);
    setStatus(initialItemStatus(next, next === "task" ? assigneeId : null));
  }

  function toggleTentative(checked: boolean) {
    setIsTentative(checked);
    if (checked) setToDate(date);
  }

  // A task nobody owns sits in Backlog; giving it an owner moves it to
  // Pending (and taking the owner away moves a Pending one back).
  function changeAssignee(next: number | null) {
    setAssigneeId(next);
    if (next === null && status === "pending") {
      setStatus("backlog");
    } else if (next !== null && status === "backlog") {
      setStatus("pending");
    }
  }

  function togglePrerequisite(id: number) {
    setPrerequisiteIds((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  }

  function validate(): string | null {
    if (!title.trim()) return "Title is required";
    if (isTentative && !toDate) return "Pick an end date for the range";
    if (isTentative && toDate < date) return "Range end must be on or after the start date";
    if (!isTentative && isTask && !endTime) return "Tasks need a due time — it's used for the 3-hours-before reminder";
    if (inPlan && isTask && assigneeId === null) return "Choose who this task is assigned to";
    if (inPlan && !isTask && attendees.length === 0) return "Add at least one attendee";
    if (startFloor && date < startFloor.date) return startBeforeFloorMessage("A step", startFloor);
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    try {
      const startAt = isTentative
        ? muscatInputToUTC(date, "00:00").toISOString()
        : muscatInputToUTC(date, startTime).toISOString();
      const endAt = isTentative
        ? muscatInputToUTC(toDate, "23:59").toISOString()
        : endTime
        ? muscatInputToUTC(date, endTime).toISOString()
        : null;
      const people = {
        assigneeId: isTask ? assigneeId : null,
        attendeeIds: !isTask ? attendees.map((a) => a.id) : [],
      };
      const requirements = requirementsLocked
        ? {}
        : isEdit
        ? { requiresDeliverable, newDeliverableDefs: newDefs }
        : { requiresDeliverable, deliverableDefs: newDefs };

      const res = inPlan
        ? await fetchWithTimeout(step ? `/api/plans/steps/${step.id}` : "/api/plans/steps", {
            method: step ? "PUT" : "POST",
            headers: { "Content-Type": "application/json", ...(step ? {} : { [SAVE_KEY_HEADER]: saveKey }) },
            body: JSON.stringify({
              planId: plan!.planId,
              stepType: type,
              title: title.trim(),
              description,
              startAt,
              endAt,
              ...people,
              ...requirements,
              prerequisiteStepIds: prerequisiteIds,
              ...(step ? { status } : {}),
            }),
          })
        : await fetchWithTimeout(event ? `/api/events/${event.id}` : "/api/events", {
            method: event ? "PUT" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: title.trim(),
              description,
              type,
              isTentative,
              startAt,
              endAt,
              ...people,
              status,
              ...requirements,
              ...(event ? {} : { clientKey: saveKey }),
            }),
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.saveUncertain) setSaveKey(newSaveKey());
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

  async function handleDelete() {
    if (!existing) return;
    setConfirmingDelete(false);
    setDeleting(true);
    try {
      const res = await fetchWithTimeout(step ? `/api/plans/steps/${step.id}` : `/api/events/${existing.id}`, {
        method: "DELETE",
      });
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

  const kindLabel = `${isTask ? "task" : "meeting"}${isStepItem ? " step" : ""}`;

  return (
    <>
      <ModalShell onClose={onClose} onSubmit={handleSubmit}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-heading font-semibold uppercase tracking-wide">
            {isEdit ? "Edit" : "New"} {kindLabel}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-black/40 dark:text-white/40 hover:text-black/70 dark:hover:text-white/70"
          >
            ✕
          </button>
        </div>

        {work?.step && !inPlan && (
          <p className="text-xs text-black/50 dark:text-white/50 -mt-2">
            A step in {work.step.plan_name} — its type and prerequisites are set on the plan.
          </p>
        )}

        {!typeLocked && (
          <div className="flex rounded-lg border border-black/10 dark:border-white/10 p-1 text-sm">
            {(["meeting", "task"] as const).map((t) => (
              <span key={t} className="btn-glow flex-1">
                <button
                  type="button"
                  onClick={() => selectType(t)}
                  className={`w-full btn-skew py-1.5 font-medium transition-colors ${
                    type === t ? "bg-accent text-ink" : "text-black/50 dark:text-white/50"
                  }`}
                >
                  {t === "meeting" ? "Meeting" : "Task"}
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="space-y-1">
          <label className="text-sm font-medium">Title</label>
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required />
        </div>

        {!isTask && !isStepItem && (
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={isTentative} onChange={(e) => toggleTentative(e.target.checked)} />
            <span>Tentative — not sure of the exact time yet, pick a date range instead</span>
          </label>
        )}

        {isTentative ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-sm font-medium">From date</label>
              <input type="date" className={dateClass} value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">To date</label>
              <input
                type="date"
                className={dateClass}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                min={date}
                required
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1 col-span-1">
              <label className="text-sm font-medium">Date</label>
              <input
                type="date"
                className={dateClass}
                value={date}
                min={startFloor?.date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1 col-span-1">
              <label className="text-sm font-medium">Start</label>
              <input type="time" className={dateClass} value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            </div>
            <div className="space-y-1 col-span-1">
              <label className="text-sm font-medium">{isTask ? "Due" : "End (optional)"}</label>
              <input
                type="time"
                className={dateClass}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required={isTask}
              />
            </div>
          </div>
        )}

        {startFloor && (
          <p className="text-xs text-black/40 dark:text-white/40 -mt-2">
            Can&rsquo;t start before {startFloor.date} &mdash; the start of {startFloor.label}.
          </p>
        )}
        <p className="text-xs text-black/40 dark:text-white/40 -mt-2">
          {isTentative
            ? "This shows on every day in the range on the calendar, and in each of those days’ digest emails. No fixed time means no reminder emails for this one."
            : isTask
            ? "A reminder email goes out 3 hours before the due time, and once if it's still not done after it."
            : "A reminder email goes out 1 hour before it starts, and once if it hasn't been marked Attended or Cancelled after it ends."}
        </p>

        {!isTask && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Attendees</label>
            {canManageAttendees ? (
              <div className="space-y-2">
                {attendees.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {attendees.map((a) => (
                      <span
                        key={a.id}
                        className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 dark:bg-accent/20 text-accent dark:text-blue-300 text-xs font-medium pl-2.5 pr-1.5 py-1"
                      >
                        {a.username}
                        <button
                          type="button"
                          onClick={() => removeAttendee(a.id)}
                          aria-label={`Remove ${a.username}`}
                          className="text-accent/60 hover:text-red-600 dark:text-blue-300/60 dark:hover:text-red-400"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="relative">
                  <input
                    className={inputClass}
                    value={attendeeQuery}
                    onChange={(e) => setAttendeeQuery(e.target.value)}
                    placeholder="Search people to invite by name..."
                    aria-label="Search people to invite"
                  />
                  {attendeeQuery.trim() && (
                    <div className="absolute z-10 mt-1 w-full rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-neutral-900 shadow-lg max-h-40 overflow-y-auto">
                      {attendeeSuggestions.length > 0 ? (
                        attendeeSuggestions.map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => addAttendee(u)}
                            className="block w-full text-left px-3 py-2 text-sm hover:bg-black/[0.03] dark:hover:bg-white/5"
                          >
                            {u.username}
                          </button>
                        ))
                      ) : (
                        <div className="px-3 py-2 text-sm text-black/40 dark:text-white/40">No matching users</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-black/60 dark:text-white/60">
                {attendees.length > 0 ? attendees.map((a) => a.username).join(", ") : "No attendees yet"}
                <span className="block text-xs text-black/40 dark:text-white/40 mt-1">
                  Only the creator or an Admin can change who&rsquo;s invited.
                </span>
              </p>
            )}
          </div>
        )}

        {isTask && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Assigned to</label>
            {canPickAnyAssignee ? (
              <select
                required={inPlan}
                className={`${dateClass} [color-scheme:light]`}
                value={assigneeId ?? ""}
                onChange={(e) => changeAssignee(e.target.value ? Number(e.target.value) : null)}
              >
                <option className={optionClass} value="">
                  {inPlan ? "Choose who’s responsible…" : "Unassigned (Backlog)"}
                </option>
                {allUsers.map((u) => (
                  <option key={u.id} className={optionClass} value={u.id}>
                    {u.username}
                    {u.id === viewer.uid ? " (you)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={assigneeId === viewer.uid}
                    onChange={(e) => changeAssignee(e.target.checked ? viewer.uid : null)}
                  />
                  Assign this task to me
                </label>
                <p className="text-xs text-black/40 dark:text-white/40">
                  You can only assign tasks to yourself — leave unchecked to drop it in the Backlog.
                </p>
              </>
            )}
          </div>
        )}

        {inPlan && selectableSteps.length > 0 && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Prerequisites</label>
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto border border-black/10 dark:border-white/10 rounded-lg p-2">
              {selectableSteps.map((s) => {
                const selected = prerequisiteIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => togglePrerequisite(s.id)}
                    aria-pressed={selected}
                    className={`rounded-full text-xs font-medium px-2.5 py-1 border ${
                      selected
                        ? "bg-accent/10 dark:bg-accent/20 text-accent dark:text-blue-300 border-accent/30"
                        : "border-black/10 dark:border-white/10 text-black/50 dark:text-white/50 hover:bg-black/[0.03] dark:hover:bg-white/5"
                    }`}
                  >
                    {s.title}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-black/40 dark:text-white/40">
              This step can only be marked done once every selected prerequisite is Done, Skipped, or N/A.
            </p>
          </div>
        )}

        {requirementsLocked ? (
          <p className="text-xs text-black/40 dark:text-white/40">
            What Done waits for is set on its plan ({work?.step?.plan_name}) by an Admin.
          </p>
        ) : (
          <DeliverableRequirementEditor
            type={type}
            requiresDeliverable={requiresDeliverable}
            onRequiresDeliverableChange={setRequiresDeliverable}
            existingDefs={existing?.deliverable_defs ?? []}
            newDefs={newDefs}
            onNewDefsChange={setNewDefs}
          />
        )}

        {showStatus && (
          <div className="space-y-1">
            <label className="text-sm font-medium">Status</label>
            <StatusButtons
              type={type}
              value={status}
              choices={statusChoices}
              onPick={setStatus}
              deniedTitle={(s) => statusDeniedMessage(statusItem, s)}
              readOnlyNote={
                typeSwitched
                  ? `Changing it to a ${type} restarts it at ${ITEM_STATUS_LABELS[status]}.`
                  : "You can't change this status."
              }
            />
          </div>
        )}

        <div className="space-y-1">
          <label className="text-sm font-medium">Description / notes</label>
          <textarea
            className={`${inputClass} min-h-[100px]`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Details, agenda, notes, links..."
          />
        </div>

        <FormError message={error} />

        <div className="flex items-center justify-between pt-2">
          {isEdit ? (
            <span className="btn-glow inline-block">
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                disabled={deleting}
                className="btn-skew text-sm text-red-600 dark:text-red-400 disabled:opacity-50"
              >
                <BusyLabel busy={deleting} label="Deleting...">Delete</BusyLabel>
              </button>
            </span>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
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
              <button
                type="submit"
                disabled={saving}
                className="bg-accent text-ink btn-skew px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                <BusyLabel busy={saving} label="Saving...">Save</BusyLabel>
              </button>
            </span>
          </div>
        </div>
      </ModalShell>

      <AnimatePresence>
        {confirmingDelete && existing && (
          <ConfirmModal
            title={`Delete ${kindLabel}`}
            message={
              isStepItem
                ? `Delete "${existing.title}"? It's a step in ${inPlan ? "this plan" : work?.step?.plan_name ?? "a plan"} — the step and its calendar entry both go.`
                : `Delete "${existing.title}"?`
            }
            confirmLabel="Delete"
            loading={deleting}
            onConfirm={handleDelete}
            onCancel={() => setConfirmingDelete(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
