import { isAdminLevel, type UserRole } from "@/lib/users";
import { getSubordinateIds, loadOrgSnapshot } from "@/lib/orgHierarchy";
import { checkCanMarkStepDone, getStepByEventId } from "@/lib/planSteps";
import { doneBlockedMessage } from "@/lib/planDisplay";
import { getEventById, getEventWork } from "@/lib/events";
import { isDeliverableGateSatisfied } from "@/lib/planDeliverablesDisplay";
import { statusChoicesFor, statusDeniedMessage, type ItemStatus, type StatusItem } from "@/lib/itemStatus";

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

  const subordinateIds = await subordinateIdsFor(actor.uid, actor.role);
  const choices = statusChoicesFor({ uid: actor.uid, isAdmin: isAdminLevel(actor.role) }, item, subordinateIds);
  if (!choices.includes(next)) return { ok: false, error: statusDeniedMessage(item, next), httpStatus: 403 };

  if (next === "done" && eventId !== null) {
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

async function plainItemWorkDone(eventId: number): Promise<boolean> {
  const [event, work] = await Promise.all([getEventById(eventId), getEventWork(eventId)]);
  if (!event || !work) return true; // gone — the caller's write reports that
  return isDeliverableGateSatisfied({ ...event, ...work });
}
