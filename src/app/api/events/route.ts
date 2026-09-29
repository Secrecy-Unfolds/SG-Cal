import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getSubordinateIds, loadOrgSnapshot } from "@/lib/orgHierarchy";
import {
  createEvent,
  getEventById,
  isEventType,
  isEventVisibleToViewer,
  isTaskStatus,
  listEventsBetween,
  resolveTaskAssignment,
  setAttendees,
  validateEventTiming,
} from "@/lib/events";
import { getEmailsByIds } from "@/lib/users";
import { sendMailInBackground, getAllRecipientEmails } from "@/lib/mailer";
import { eventCreatedEmail } from "@/lib/emailTemplates";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");

  if (!fromParam || !toParam) {
    return NextResponse.json({ error: "from and to query params required (ISO dates)" }, { status: 400 });
  }
  const from = new Date(fromParam);
  const to = new Date(toParam);
  if (isNaN(from.getTime()) || isNaN(to.getTime())) {
    return NextResponse.json({ error: "Invalid from/to date" }, { status: 400 });
  }

  const events = await listEventsBetween(from, to);

  if (isAdminLevel(session.role)) {
    return NextResponse.json({ events });
  }

  // Hierarchical visibility (v4): a plain viewer sees their own events plus
  // their subordinates' — see isEventVisibleToViewer's own comment.
  const snapshot = await loadOrgSnapshot();
  const subordinateIds = new Set(getSubordinateIds(snapshot, session.uid));
  const visible = events.filter((e) => isEventVisibleToViewer(e, session.uid, subordinateIds));
  return NextResponse.json({ events: visible });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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

  if (!title || !startAtStr) {
    return NextResponse.json({ error: "title and startAt are required" }, { status: 400 });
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
    requestedStatus,
  });
  if (!assignment.ok) {
    return NextResponse.json({ error: assignment.error }, { status: assignment.httpStatus });
  }

  let event = await createEvent({
    title,
    description,
    type,
    isTentative,
    startAt,
    endAt,
    createdBy: session.uid,
    assigneeId: assignment.assigneeId,
    status: assignment.status,
  });

  let recipients: string[];
  if (type === "meeting") {
    await setAttendees(event.id, requestedAttendeeIds);
    event = (await getEventById(event.id)) ?? event;
    recipients = await getEmailsByIds(event.attendees.map((a) => a.id));
  } else {
    recipients = await getAllRecipientEmails("calendar");
  }

  const { subject, html } = eventCreatedEmail(event);
  sendMailInBackground({ to: recipients, subject, html });

  return NextResponse.json({ event }, { status: 201 });
}
