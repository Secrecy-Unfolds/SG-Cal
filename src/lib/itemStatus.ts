// The status lists for calendar items and Strategy steps (docs/erp-v5-roadmap.md,
// "Calendar ↔ Strategy"). The status lives on the event (0.4.73). A task
// and a meeting have different lists (the user's call, 0.5.0: "it should
// only have pending, attending now, attended, cancelled"):
// - Task: Backlog, Pending, In Progress, Review Needed, Blocked, Done,
//   Skipped, N/A (Calendar's old "closed" became Done).
// - Meeting: Pending, Attending Now, Attended, Cancelled.
// Attended is a meeting's Done (counts as completed: plan progress,
// prerequisites, completed_at, the Done gate); Cancelled is its Skipped
// (finished, but left out of plan progress). The database only accepts a
// type's own statuses (events_status_check). `TaskStatus` (eventDisplay.ts)
// and `StepStatus` (planDisplay.ts) are names for this same type.
// Client-safe (no imports).

export type ItemStatus =
  | "backlog"
  | "pending"
  | "in_progress"
  | "review_needed"
  | "blocked"
  | "done"
  | "skipped"
  | "na"
  | "attending"
  | "attended"
  | "cancelled";

export const TASK_STATUS_LIST: ItemStatus[] = [
  "backlog",
  "pending",
  "in_progress",
  "review_needed",
  "blocked",
  "done",
  "skipped",
  "na",
];

export const MEETING_STATUS_LIST: ItemStatus[] = ["pending", "attending", "attended", "cancelled"];

// Every status of either kind (validation; the lists above for showing them).
export const ITEM_STATUSES: ItemStatus[] = [...TASK_STATUS_LIST, "attending", "attended", "cancelled"];

export function statusesFor(type: "meeting" | "task"): ItemStatus[] {
  return type === "meeting" ? MEETING_STATUS_LIST : TASK_STATUS_LIST;
}

export function isStatusForType(status: ItemStatus, type: "meeting" | "task"): boolean {
  return statusesFor(type).includes(status);
}

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  backlog: "Backlog",
  pending: "Pending",
  in_progress: "In Progress",
  review_needed: "Review Needed",
  blocked: "Blocked",
  done: "Done",
  skipped: "Skipped",
  na: "N/A",
  attending: "Attending Now",
  attended: "Attended",
  cancelled: "Cancelled",
};

export function isItemStatus(value: unknown): value is ItemStatus {
  return ITEM_STATUSES.includes(value as ItemStatus);
}

// Finished: resolved for prerequisites and reminders.
export const FINISHED_STATUSES: readonly ItemStatus[] = ["done", "skipped", "na", "attended", "cancelled"];

export function isFinishedStatus(status: ItemStatus): boolean {
  return FINISHED_STATUSES.includes(status);
}

// For SQL: `e.status NOT IN ${FINISHED_STATUS_SQL}` = still open.
export const FINISHED_STATUS_SQL = `('done', 'skipped', 'na', 'attended', 'cancelled')`;

// Completed — a task's Done, a meeting's Attended: counts toward plan
// progress, sets completed_at, and is what the Done gate guards.
export function isDoneStatus(status: ItemStatus): boolean {
  return status === "done" || status === "attended";
}

export function doneStatusFor(type: "meeting" | "task"): ItemStatus {
  return type === "meeting" ? "attended" : "done";
}

// Finished without being done (Skipped, N/A, Cancelled) — satisfies a
// prerequisite but is left out of the progress percentage.
export function isDroppedStatus(status: ItemStatus): boolean {
  return status === "skipped" || status === "na" || status === "cancelled";
}

// A meeting's Minutes of Meeting can only be written while it's Attending
// Now or once it's Attended (the user, 0.5.0).
export function canEditMinutesInStatus(status: ItemStatus): boolean {
  return status === "attending" || status === "attended";
}

export const ITEM_STATUS_BADGE_CLASS: Record<ItemStatus, string> = {
  backlog: "bg-black/5 dark:bg-white/10 text-black/50 dark:text-white/50",
  pending: "bg-amber-500/10 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300",
  in_progress: "bg-blue-500/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300",
  review_needed: "bg-violet-500/10 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300",
  blocked: "bg-red-500/10 dark:bg-red-500/20 text-red-700 dark:text-red-300",
  done: "bg-green-500/10 dark:bg-green-500/20 text-green-700 dark:text-green-300",
  skipped: "bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40",
  na: "bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40",
  attending: "bg-blue-500/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300",
  attended: "bg-green-500/10 dark:bg-green-500/20 text-green-700 dark:text-green-300",
  cancelled: "bg-black/5 dark:bg-white/10 text-black/40 dark:text-white/40",
};

// The matching .card-glow-* utility (globals.css) for a clickable chip.
export const ITEM_STATUS_GLOW_CLASS: Record<ItemStatus, string> = {
  backlog: "card-glow-gray",
  pending: "card-glow-amber",
  in_progress: "card-glow-blue",
  review_needed: "card-glow-violet",
  blocked: "card-glow-red",
  done: "card-glow-green",
  skipped: "card-glow-gray",
  na: "card-glow-gray",
  attending: "card-glow-blue",
  attended: "card-glow-green",
  cancelled: "card-glow-gray",
};

// Where a new meeting/task starts (Calendar create, a new or cloned plan
// step): a task nobody owns yet sits in Backlog; anything else is Pending.
export function initialItemStatus(type: "meeting" | "task", assigneeId: number | null): ItemStatus {
  return type === "task" && assigneeId === null ? "backlog" : "pending";
}

export type StatusActor = { uid: number; isAdmin: boolean };

export type StatusItem = {
  type: "meeting" | "task";
  status: ItemStatus;
  assignee_id: number | null;
  created_by: number | null;
  attendees: { id: number }[];
};

// Which statuses this person may move this item to — always from the
// item's own list (statusesFor) — the current one included when they may
// change it at all; empty = they can't change it. Decided 2026-11-16
// (roadmap phase 2), the same for Calendar and Strategy:
// - Admin-level: any.
// - A task: anyone above its assignee in the hierarchy may set any status
//   — that's who approves the work. The assignee works it up to Review
//   Needed (or Blocked) but can't finish it (Done/Skipped/N/A) or reopen
//   one that's finished: the review step Calendar had for "Closed". An
//   unassigned task: anyone may set an unfinished status; finishing it
//   needs an Admin.
// - A meeting: its organizer (creator) and attendees, any of its statuses.
// `subordinateIds`: everyone below the actor (getSubordinateIds).
// The Done gate (prerequisites, deliverables, Minutes of Meeting) is
// separate and still applies on top — see checkCanMarkStepDone.
export function statusChoicesFor(
  actor: StatusActor,
  item: StatusItem,
  subordinateIds: ReadonlySet<number>
): ItemStatus[] {
  const all = statusesFor(item.type);
  if (actor.isAdmin) return all;

  if (item.type === "meeting") {
    const involved = item.created_by === actor.uid || item.attendees.some((a) => a.id === actor.uid);
    return involved ? all : [];
  }

  const unfinished = all.filter((s) => !isFinishedStatus(s));
  if (item.assignee_id !== null && subordinateIds.has(item.assignee_id)) return all;
  if (item.assignee_id === actor.uid || item.assignee_id === null) {
    return isFinishedStatus(item.status) ? [] : unfinished;
  }
  return [];
}

// Who fills in an item's work (0.4.74, decided 2026-11-16, the same for
// Calendar and Strategy): a task's deliverables — its assignee; a
// meeting's Minutes of Meeting (and any attachments) — its organizer and
// attendees; Admin-level always. Defining what's required is part of
// editing the item, not this.
export function canFillWork(actor: StatusActor, item: Omit<StatusItem, "status">): boolean {
  if (actor.isAdmin) return true;
  if (item.type === "task") return item.assignee_id === actor.uid;
  return item.created_by === actor.uid || item.attendees.some((a) => a.id === actor.uid);
}

export function fillWorkDeniedMessage(type: "meeting" | "task"): string {
  return type === "task"
    ? "Only the task's assignee or an Admin can fill in its deliverables."
    : "Only the meeting's organizer, its attendees or an Admin can fill in its minutes.";
}

// Why `next` was refused, for the 403 message.
export function statusDeniedMessage(item: StatusItem, next: ItemStatus): string {
  if (item.type === "task" && isFinishedStatus(next)) {
    return "Only someone above the assignee, or an Admin, can finish a task — move it to Review Needed instead.";
  }
  if (item.type === "task" && isFinishedStatus(item.status)) {
    return "This task is finished — only someone above the assignee, or an Admin, can reopen it.";
  }
  return item.type === "meeting"
    ? "Only the meeting's organizer, its attendees or an Admin can change its status."
    : "Only the assignee, someone above them, or an Admin can change this task's status.";
}
