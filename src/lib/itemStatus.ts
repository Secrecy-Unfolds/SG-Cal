// One status list for every calendar meeting/task and every Strategy step
// (docs/erp-v5-roadmap.md, "Calendar ↔ Strategy", phase 2, 0.4.73). Before,
// a Calendar task had its own Kanban list (backlog/pending/in_progress/
// review_needed/closed) and a step had another (pending/done/blocked/
// skipped/na), stored separately. Now the status lives on the event and
// both are this list; Calendar's "closed" became "done". `TaskStatus`
// (eventDisplay.ts) and `StepStatus` (planDisplay.ts) are names for this
// same type. Client-safe (no imports).

export type ItemStatus =
  | "backlog"
  | "pending"
  | "in_progress"
  | "review_needed"
  | "blocked"
  | "done"
  | "skipped"
  | "na";

export const ITEM_STATUSES: ItemStatus[] = [
  "backlog",
  "pending",
  "in_progress",
  "review_needed",
  "blocked",
  "done",
  "skipped",
  "na",
];

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  backlog: "Backlog",
  pending: "Pending",
  in_progress: "In Progress",
  review_needed: "Review Needed",
  blocked: "Blocked",
  done: "Done",
  skipped: "Skipped",
  na: "N/A",
};

export function isItemStatus(value: unknown): value is ItemStatus {
  return ITEM_STATUSES.includes(value as ItemStatus);
}

// Finished: counts as resolved for plan progress, prerequisites and
// reminders (Skipped/N/A satisfy prerequisites but are left out of the
// progress percentage — see planDisplay.ts).
export const FINISHED_STATUSES: readonly ItemStatus[] = ["done", "skipped", "na"];

export function isFinishedStatus(status: ItemStatus): boolean {
  return FINISHED_STATUSES.includes(status);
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

// Which statuses this person may move this item to (the current one
// included when they may change it at all; empty = they can't change it).
// Decided 2026-11-16 (roadmap phase 2), the same for Calendar and Strategy:
// - Admin-level: any.
// - A task: anyone above its assignee in the hierarchy may set any status
//   — that's who approves the work. The assignee works it up to Review
//   Needed (or Blocked) but can't finish it (Done/Skipped/N/A) or reopen
//   one that's finished: the review step Calendar had for "Closed". An
//   unassigned task: anyone may set an unfinished status; finishing it
//   needs an Admin.
// - A meeting: its organizer (creator) and attendees, any status.
// `subordinateIds`: everyone below the actor (getSubordinateIds).
// The Done gate (prerequisites, deliverables, Minutes of Meeting) is
// separate and still applies on top — see checkCanMarkStepDone.
export function statusChoicesFor(
  actor: StatusActor,
  item: StatusItem,
  subordinateIds: ReadonlySet<number>
): ItemStatus[] {
  if (actor.isAdmin) return ITEM_STATUSES;
  const unfinished = ITEM_STATUSES.filter((s) => !isFinishedStatus(s));

  if (item.type === "meeting") {
    const involved = item.created_by === actor.uid || item.attendees.some((a) => a.id === actor.uid);
    return involved ? ITEM_STATUSES : [];
  }

  if (item.assignee_id !== null && subordinateIds.has(item.assignee_id)) return ITEM_STATUSES;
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
