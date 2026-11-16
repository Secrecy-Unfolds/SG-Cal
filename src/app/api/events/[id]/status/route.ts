import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getEventById, isTaskStatus, setEventStatus } from "@/lib/events";
import { checkStatusChange, notifyIfMeetingCancelled } from "@/lib/itemStatusServer";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Status only, from the calendar's item view (0.4.73). Separate from PUT
// (the full edit) because more people may change an item's status than
// may edit it: a manager approving their report's task (Review Needed →
// Done) can't edit the task itself. Who may set what: lib/itemStatus.ts.
// A Strategy step's event passes the step's Done gate here too.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  if (!isTaskStatus(body?.status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });

  const existing = await getEventById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("event") }, { status: 404 });

  const check = await checkStatusChange({ uid: session.uid, role: session.role }, id, existing, body.status);
  if (!check.ok) return NextResponse.json({ error: check.error, reason: check.reason }, { status: check.httpStatus });

  if (!(await setEventStatus(id, body.status, session.uid))) {
    return NextResponse.json({ error: goneMessage("event") }, { status: 404 });
  }
  await notifyIfMeetingCancelled(existing, id, session.username);
  const event = await getEventById(id);
  if (!event) return NextResponse.json({ error: goneMessage("event") }, { status: 404 });
  return NextResponse.json({ event });
}
