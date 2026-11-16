import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getEventById, getEventWork } from "@/lib/events";
import { upsertMinutesOfMeeting } from "@/lib/planMinutesOfMeeting";
import { canEditMinutesInStatus, canFillWork, fillWorkDeniedMessage } from "@/lib/itemStatus";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// A meeting's Minutes of Meeting (0.4.74 — any calendar meeting, Strategy
// step or not; was /api/plans/steps/[id]/mom, Admin-only). Filled by the
// meeting's organizer, its attendees or an Admin (canFillWork).
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const event = await getEventById(id);
  if (!event) return NextResponse.json({ error: goneMessage("meeting") }, { status: 404 });
  if (event.type !== "meeting") {
    return NextResponse.json({ error: "Minutes of Meeting only apply to a meeting" }, { status: 400 });
  }
  if (!canFillWork({ uid: session.uid, isAdmin: isAdminLevel(session.role) }, event)) {
    return NextResponse.json({ error: fillWorkDeniedMessage("meeting") }, { status: 403 });
  }
  // Only while it's happening or after (the user, 0.5.0).
  if (!canEditMinutesInStatus(event.status)) {
    return NextResponse.json(
      { error: "Minutes of Meeting can only be filled while the meeting is Attending Now or Attended" },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const attendees = typeof body?.attendees === "string" ? body.attendees : "";
  const discussion = typeof body?.discussion === "string" ? body.discussion : "";
  const decisions = typeof body?.decisions === "string" ? body.decisions : "";
  const actionItems = typeof body?.actionItems === "string" ? body.actionItems : "";

  await upsertMinutesOfMeeting(id, { attendees, discussion, decisions, actionItems }, session.uid);
  return NextResponse.json({ work: await getEventWork(id) });
}
