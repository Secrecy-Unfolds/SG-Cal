import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { getEventById } from "@/lib/events";
import { getDeliverableDef, setDeliverableTextValue } from "@/lib/planDeliverables";
import { canFillWork, fillWorkDeniedMessage } from "@/lib/itemStatus";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Fills a text deliverable (0.4.74 — any calendar item's, Strategy step or
// not; was under /api/plans/steps/[id]/deliverables, Admin-only). Image/PDF
// deliverables go through ./upload. Who: canFillWork — a task's assignee, a
// meeting's organizer/attendees, or an Admin.
export async function PUT(req: NextRequest, { params }: { params: { id: string; defId: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const eventId = parseId(params.id);
  const defId = parseId(params.defId);
  if (!eventId || !defId) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const [event, def] = await Promise.all([getEventById(eventId), getDeliverableDef(defId)]);
  if (!event || !def || def.event_id !== eventId) {
    return NextResponse.json({ error: goneMessage("deliverable") }, { status: 404 });
  }
  if (!canFillWork({ uid: session.uid, isAdmin: isAdminLevel(session.role) }, event)) {
    return NextResponse.json({ error: fillWorkDeniedMessage(event.type) }, { status: 403 });
  }
  if (def.kind !== "text") {
    return NextResponse.json({ error: "Only a text deliverable can be filled this way — upload a file for image/PDF" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const textValue = typeof body?.textValue === "string" ? body.textValue : "";

  await setDeliverableTextValue(defId, textValue, session.uid);
  return NextResponse.json({ ok: true });
}
