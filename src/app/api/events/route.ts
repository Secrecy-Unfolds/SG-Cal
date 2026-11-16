import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getSubordinateIds, loadOrgSnapshot } from "@/lib/orgHierarchy";
import {
  createEvent,
  isEventType,
  isEventVisibleToViewer,
  isTaskStatus,
  listEventsBetween,
  resolveTaskAssignment,
  validateEventTiming,
} from "@/lib/events";
import { findMissingUserIds, getEmailsByIds, MISSING_USER_ERROR } from "@/lib/users";
import { sendMailInBackground, getAllRecipientEmails } from "@/lib/mailer";
import { eventCreatedEmail } from "@/lib/emailTemplates";
import { initialItemStatus } from "@/lib/itemStatus";
import { checkStatusChange } from "@/lib/itemStatusServer";
import { parseDeliverableDefs } from "@/lib/planDeliverables";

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
  // What Done waits for (0.4.74): a task's deliverables, a meeting's minutes.
  const requiresDeliverable = body?.requiresDeliverable === true;
  const deliverableDefs = parseDeliverableDefs(body?.deliverableDefs);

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
  });
  if (!assignment.ok) {
    return NextResponse.json({ error: assignment.error }, { status: assignment.httpStatus });
  }

  // A new item starts in Backlog/Pending (lib/itemStatus.ts); starting it on
  // anything else is checked like any status change — e.g. a plain user
  // can't create their own task already Done.
  const initialStatus = initialItemStatus(type, assignment.assigneeId);
  const status = requestedStatus ?? initialStatus;
  const statusCheck = await checkStatusChange(
    { uid: session.uid, role: session.role },
    null,
    {
      type,
      status: initialStatus,
      assignee_id: assignment.assigneeId,
      created_by: session.uid,
      attendees: requestedAttendeeIds.map((id) => ({ id })),
    },
    status
  );
  if (!statusCheck.ok) {
    return NextResponse.json({ error: statusCheck.error }, { status: statusCheck.httpStatus });
  }

  // Checked before the first write (0.4.64) — a stale picker's deleted user
  // used to fail the attendee insert after the event was already created
  // (since 0.4.70 both are one transaction, but a clean 409 still beats a
  // rolled-back 500).
  if (type === "meeting" && (await findMissingUserIds(requestedAttendeeIds)).length > 0) {
    return NextResponse.json({ error: MISSING_USER_ERROR }, { status: 409 });
  }

  // 0.4.70: the form's save key (one per open "New meeting/task" form). A
  // retry with the same key updates the event the first attempt created
  // instead of making a second one; the event and its attendees are saved
  // in one transaction (createEvent in lib/events.ts).
  const clientKey =
    typeof body?.clientKey === "string" && /^[A-Za-z0-9-]{16,100}$/.test(body.clientKey) ? body.clientKey : null;

  const result = await createEvent({
    title,
    description,
    type,
    isTentative,
    startAt,
    endAt,
    createdBy: session.uid,
    assigneeId: assignment.assigneeId,
    status,
    attendeeIds: requestedAttendeeIds,
    clientKey,
    requiresDeliverable,
    deliverableDefs,
  });
  if (!result) {
    return NextResponse.json({ error: "This save key belongs to another event — reload the page and try again" }, { status: 409 });
  }
  const { event, created, previousAttendeeIds } = result;

  // A first save emails as before. A retry that landed on the existing event
  // emails only attendees it added — everyone else was told the first time.
  let recipients: string[];
  if (type === "meeting") {
    const before = new Set(created ? [] : previousAttendeeIds ?? []);
    recipients = await getEmailsByIds(event.attendees.map((a) => a.id).filter((id) => !before.has(id)));
  } else {
    recipients = created ? await getAllRecipientEmails("calendar") : [];
  }
  if (recipients.length > 0) {
    const { subject, html } = eventCreatedEmail(event);
    sendMailInBackground({ to: recipients, subject, html });
  }

  return NextResponse.json({ event }, { status: created ? 201 : 200 });
}
