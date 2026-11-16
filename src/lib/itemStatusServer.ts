import { isAdminLevel, type UserRole } from "@/lib/users";
import { getSubordinateIds, loadOrgSnapshot } from "@/lib/orgHierarchy";
import { checkCanMarkStepDone, getStepByEventId } from "@/lib/planSteps";
import { doneBlockedMessage } from "@/lib/planDisplay";
import { getEventById, getEventWork } from "@/lib/events";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground } from "@/lib/mailer";
import { meetingCancelledEmail } from "@/lib/emailTemplates";
import { isDeliverableGateSatisfied } from "@/lib/planDeliverablesDisplay";
import {
  ITEM_STATUS_LABELS,
  isDoneStatus,
  isStatusForType,
  statusChoicesFor,
  statusDeniedMessage,
  type ItemStatus,
  type StatusItem,
} from "@/lib/itemStatus";

// Server side of the one status rule (lib/itemStatus.ts): every route that
// changes a meeting's/task's/step's status runs this first — the calendar's
// create and edit forms, PATCH /api/events/[id]/status and the plan step
// status route — so Calendar and Strategy can't drift apart.

// Everyone below this person in the hierarchy (empty for Admin-level, who
// don't need it — statusChoicesFor lets them set anything).
export async function subordinateIdsFor(uid: number, role: UserRole): Promise<Set<number>> {
  if (isAdminLevel(role)) return new Set();
  return new Set(getSubordinateIds(await loadOrgSnapshot(), uid));
}

export type StatusCheck = { ok: true } | { ok: false; error: string; httpStatus: number; reason?: string };

// May `actor` move `item` (currently item.status) to `next`? Staying on the
// same status is always fine. Done also has to pass the step's own gate
// (prerequisites, deliverables, Minutes of Meeting) when the event belongs
// to a plan step. `eventId` is null for an item that doesn't exist yet.
export async function checkStatusChange(
  actor: { uid: number; role: UserRole },
  eventId: number | null,
  item: StatusItem,
  next: ItemStatus
): Promise<StatusCheck> {
  if (next === item.status) return { ok: true };
  if (!isStatusForType(next, item.type)) {
    return { ok: false, error: `${ITEM_STATUS_LABELS[next]} isn't one of a ${item.type}'s statuses`, httpStatus: 400 };
  }

  const subordinateIds = await subordinateIdsFor(actor.uid, actor.role);
  const choices = statusChoicesFor({ uid: actor.uid, isAdmin: isAdminLevel(actor.role) }, item, subordinateIds);
  if (!choices.includes(next)) return { ok: false, error: statusDeniedMessage(item, next), httpStatus: 403 };

  // Done for a task, Attended for a meeting.
  if (isDoneStatus(next) && eventId !== null) {
    const step = await getStepByEventId(eventId);
    if (step) {
      const gate = await checkCanMarkStepDone(step);
      if (!gate.ok) return { ok: false, error: doneBlockedMessage(gate.reason, item.type), httpStatus: 400, reason: gate.reason };
    } else if (!(await plainItemWorkDone(eventId))) {
      // A plain Calendar item: the same deliverable rule as a step (0.4.74).
      return {
        ok: false,
        error: doneBlockedMessage("deliverable_incomplete", item.type),
        httpStatus: 400,
        reason: "deliverable_incomplete",
      };
    }
  }
  return { ok: true };
}

// A meeting that has just become Cancelled emails all its attendees (the
// user, 0.4.82: "send an email to all attendees that meeting is cancelled
// and keep the meeting in calender tagged as cancelled"). Called after the
// write by every route that changes a status — the calendar's status
// buttons and edit form, a plan step's status buttons and edit form.
// `before` is the meeting as it was; returns whether an email went out.
export async function notifyIfMeetingCancelled(
  before: { type: "meeting" | "task"; status: ItemStatus },
  eventId: number,
  who: string
): Promise<boolean> {
  if (before.type !== "meeting" || before.status === "cancelled") return false;
  const after = await getEventById(eventId);
  if (!after || after.status !== "cancelled") return false;
  const recipients = await getEmailsByIds(after.attendees.map((a) => a.id));
  if (recipients.length === 0) return false;
  const { subject, html } = meetingCancelledEmail(after, who);
  sendMailInBackground({ to: recipients, subject, html });
  return true;
}

async function plainItemWorkDone(eventId: number): Promise<boolean> {
  const [event, work] = await Promise.all([getEventById(eventId), getEventWork(eventId)]);
  if (!event || !work) return true; // gone — the caller's write reports that
  return isDeliverableGateSatisfied({ ...event, ...work });
}
