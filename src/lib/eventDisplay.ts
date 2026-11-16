import { formatMuscatDateOnly, formatMuscatDateTime } from "@/lib/time";
import type { UserRole } from "@/lib/users";
import type { DeliverableDefRow } from "@/lib/planDeliverablesDisplay";
import type { MinutesOfMeetingRow } from "@/lib/planMinutesOfMeetingDisplay";
import {
  TASK_STATUS_LIST,
  ITEM_STATUS_LABELS,
  ITEM_STATUS_BADGE_CLASS,
  ITEM_STATUS_GLOW_CLASS,
  isItemStatus,
  type ItemStatus,
} from "@/lib/itemStatus";

// Since 0.4.73 a meeting's/task's status is the one list every calendar
// item and Strategy step shares (lib/itemStatus.ts); these names stay so
// existing imports keep working.
export type TaskStatus = ItemStatus;
export const TASK_STATUSES = TASK_STATUS_LIST;
export const TASK_STATUS_LABELS = ITEM_STATUS_LABELS;
export const isTaskStatus = isItemStatus;
export const TASK_STATUS_BADGE_CLASS = ITEM_STATUS_BADGE_CLASS;
// .card-glow-* per status, so a clickable chip glows its own status color.
export const TASK_STATUS_GLOW_CLASS = ITEM_STATUS_GLOW_CLASS;

export type DisplayEvent = {
  type: "meeting" | "task";
  is_tentative: boolean;
  start_at: string;
  end_at: string | null;
  status: TaskStatus;
};

export function eventTypeLabel(ev: DisplayEvent): string {
  if (ev.type === "task") return "Task";
  if (ev.status === "cancelled") return "Cancelled meeting";
  return ev.is_tentative ? "Tentative meeting" : "Meeting";
}

// A task's color reflects its status (lib/itemStatus.ts), not a flat
// "it's a task" amber — reuses the same
// TASK_STATUS_BADGE_CLASS palette shown on the status badge in EventViewModal.
export function eventBadgeClass(ev: DisplayEvent): string {
  if (ev.type === "task" || ev.status === "cancelled") return TASK_STATUS_BADGE_CLASS[ev.status];
  if (ev.is_tentative) return "bg-violet-500/10 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300";
  return "bg-accent/10 dark:bg-accent/20 text-accent dark:text-blue-300";
}

// Same idea as eventBadgeClass, but returns a .card-glow-* utility class
// name for a clickable event's hover glow — a tentative meeting glows
// violet (matching its badge), a confirmed meeting glows the default accent
// green (plain .card-glow), and a task glows its own status color.
export function eventGlowClass(ev: DisplayEvent): string {
  if (ev.type === "task" || ev.status === "cancelled") return TASK_STATUS_GLOW_CLASS[ev.status];
  if (ev.is_tentative) return "card-glow-violet";
  return "card-glow";
}

export function formatEventWhen(ev: DisplayEvent): string {
  if (ev.is_tentative) {
    const from = formatMuscatDateOnly(new Date(ev.start_at));
    const to = ev.end_at ? formatMuscatDateOnly(new Date(ev.end_at)) : from;
    return from === to ? `Tentative — possibly ${from}` : `Tentative — sometime between ${from} and ${to}`;
  }
  const when = formatMuscatDateTime(new Date(ev.start_at));
  const endPart = ev.end_at ? ` – ${formatMuscatDateTime(new Date(ev.end_at))}` : "";
  return `${when}${endPart}`;
}

export type CurrentUser = { uid: number; role: UserRole };

// An item's work, as GET /api/events/[id] returns it (0.4.74): its
// deliverables, its minutes, and — for a Strategy step — which plan it's in.
export type EventWorkView = {
  deliverable_defs: DeliverableDefRow[];
  minutes_of_meeting: MinutesOfMeetingRow | null;
  // For a Strategy step: its plan, and the steps it waits on (0.4.76) — Done
  // also waits for those to be finished.
  step: {
    id: number;
    plan_id: number;
    plan_name: string;
    prerequisites: { title: string; status: ItemStatus }[];
  } | null;
};

// Mirrors the server-side canEditTask in lib/events.ts, without needing a DB
// round-trip — used to show/hide the Edit button before the user even tries.
export function canEditEvent(
  currentUser: CurrentUser | null,
  ev: { type: "meeting" | "task"; assignee_id: number | null }
): boolean {
  if (!currentUser) return false;
  if (ev.type !== "task") return true;
  if (currentUser.role !== "user") return true;
  return ev.assignee_id === null || ev.assignee_id === currentUser.uid;
}
