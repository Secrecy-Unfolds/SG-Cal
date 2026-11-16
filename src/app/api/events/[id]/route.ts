import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  canEditTask,
  canManageAttendees,
  deleteEvent,
  getEventById,
  getEventWork,
  isEventVisibleToViewer,
  isEventType,
  isTaskStatus,
  resolveTaskAssignment,
  setAttendees,
  updateEvent,
  validateEventTiming,
} from "@/lib/events";
import { checkStatusChange, notifyIfMeetingCancelled, subordinateIdsFor } from "@/lib/itemStatusServer";
import { initialItemStatus } from "@/lib/itemStatus";
import { findMissingUserIds, getEmailsByIds, isAdminLevel, MISSING_USER_ERROR } from "@/lib/users";
import { addDeliverableDefs, parseDeliverableDefs } from "@/lib/planDeliverables";
import { sendMailInBackground, getAllRecipientEmails } from "@/lib/mailer";
import { eventCanceledEmail, eventUpdatedEmail, meetingAttendeeRemovedEmail } from "@/lib/emailTemplates";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// One item with its work — deliverables, minutes, and the plan it belongs
// to if it's a Strategy step — for the calendar's item view (0.4.74).
// Visible to the same people the calendar shows it to (GET /api/events).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const event = await getEventById(id);
  if (!event) return NextResponse.json({ error: goneMessage("event") }, { status: 404 });
  if (
    !isAdminLevel(session.role) &&
    !isEventVisibleToViewer(event, session.uid, await subordinateIdsFor(session.uid, session.role))
  ) {
    return NextResponse.json({ error: goneMessage("event") }, { status: 404 });
  }

  return NextResponse.json({ event, work: await getEventWork(id) });
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getEventById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("event") }, { status: 404 });

  if (!canEditTask({ uid: session.uid, role: session.role }, existing)) {
    return NextResponse.json(
      { error: "Only the assignee or an Admin can edit this task" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const type = isEventType(body?.type) ? body.type : "meeting";
  const isTentative = body?.isTentative === true;
  const startAtStr = typeof body?.startAt === "string" ? body.startAt : "";
  const endAtStr = typeof body?.endAt === "string" ? body.endAt : "";
  const requestedAssigneeId = typeof body?.assigneeId === "number" ? body.assigneeId : null;
  const requestedStatus = isTaskStatus(body?.status) ? body.status : null;
  const requestedAttendeeIds: number[] = Array.isArray(body?.attendeeIds)
    ? body.attendeeIds.filter((id: unknown): id is number => typeof id === "number")
    : [];
  // What Done waits for. A Strategy step's requirements are part of the
  // plan, authored by Admins on the plan page — not changed from here.
  const isStepEvent = (await getEventWork(id))?.step != null;
  const mayChangeRequirements = !isStepEvent || isAdminLevel(session.role);
  const requiresDeliverable =
    mayChangeRequirements && typeof body?.requiresDeliverable === "boolean" ? body.requiresDeliverable : undefined;
  const newDeliverableDefs = mayChangeRequirements ? parseDeliverableDefs(body?.newDeliverableDefs) : [];

  if (!title || !startAtStr) {
    return NextResponse.json({ error: "title and startAt are required" }, { status: 400 });
  }
  // A step's type is part of its plan (0.4.76) — flipping it here would
  // leave the step and its calendar entry disagreeing.
  if (isStepEvent && (type !== existing.type || isTentative)) {
    return NextResponse.json({ error: "A Strategy step's type is set on its plan, and it can't be tentative" }, { status: 400 });
  }
  const startAt = new Date(startAtStr);
  const endAt = endAtStr ? new Date(endAtStr) : null;
  if (isNaN(startAt.getTime()) || (endAt && isNaN(endAt.getTime()))) {
    return NextResponse.json({ error: "Invalid start/end date" }, { status: 400 });
  }
  const timingError = validateEventTiming({ type, isTentative, startAt, endAt });
  if (timingError) {
    return NextResponse.json({ error: timingError }, { status: 400 });
  }

  const assignment = await resolveTaskAssignment({
    type,
    actorUid: session.uid,
    actorRole: session.role,
    requestedAssigneeId,
  });
  if (!assignment.ok) {
    return NextResponse.json({ error: assignment.error }, { status: assignment.httpStatus });
  }

  // Status: missing means unchanged — except a task in Backlog that just got
  // an assignee moves to Pending, as it always has. A real change goes
  // through the one status rule (and a step's Done gate).
  // Switching a plain item between meeting and task restarts it on the new
  // type's first status (the two have different lists, 0.5.0).
  const typeChanged = type !== existing.type;
  const status = typeChanged
    ? initialItemStatus(type, assignment.assigneeId)
    : requestedStatus ??
      (existing.status === "backlog" && type === "task" && assignment.assigneeId !== null ? "pending" : existing.status);
  if (!typeChanged) {
    const statusCheck = await checkStatusChange({ uid: session.uid, role: session.role }, id, existing, status);
    if (!statusCheck.ok) {
      return NextResponse.json({ error: statusCheck.error, reason: statusCheck.reason }, { status: statusCheck.httpStatus });
    }
  }

  // Checked before the first write (0.4.64) — see POST /api/events.
  if (type === "meeting" && (await findMissingUserIds(requestedAttendeeIds)).length > 0) {
    return NextResponse.json({ error: MISSING_USER_ERROR }, { status: 409 });
  }

  let event = await updateEvent(id, {
    title,
    description,
    type,
    isTentative,
    startAt,
    endAt,
    assigneeId: assignment.assigneeId,
    status,
    actorUid: session.uid,
    requiresDeliverable,
  });
  if (event) await addDeliverableDefs(id, newDeliverableDefs);
  if (!event) return NextResponse.json({ error: goneMessage("event") }, { status: 404 });

  let recipients: string[];
  if (type === "meeting") {
    if (canManageAttendees({ uid: session.uid, role: session.role }, existing)) {
      const { removed } = await setAttendees(event.id, requestedAttendeeIds);
      if (removed.length > 0) {
        const removedEmails = await getEmailsByIds(removed);
        const { subject: removedSubject, html: removedHtml } = meetingAttendeeRemovedEmail(
          event,
          session.username
        );
        sendMailInBackground({ to: removedEmails, subject: removedSubject, html: removedHtml });
      }
      event = (await getEventById(event.id)) ?? event;
    }
    recipients = await getEmailsByIds(event.attendees.map((a) => a.id));
  } else {
    recipients = await getAllRecipientEmails("calendar");
  }

  // Cancelled in this edit: attendees get the "cancelled" email instead of
  // the "updated" one (0.4.82).
  if (await notifyIfMeetingCancelled(existing, id, session.username)) return NextResponse.json({ event });
  const { subject, html } = eventUpdatedEmail(event, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ event });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getEventById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("event") }, { status: 404 });

  if (!canEditTask({ uid: session.uid, role: session.role }, existing)) {
    return NextResponse.json(
      { error: "Only the assignee or an Admin can delete this task" },
      { status: 403 }
    );
  }

  const recipients =
    existing.type === "meeting"
      ? await getEmailsByIds(existing.attendees.map((a) => a.id))
      : await getAllRecipientEmails("calendar");

  await deleteEvent(id);

  const { subject, html } = eventCanceledEmail(existing, session.username);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ ok: true });
}
