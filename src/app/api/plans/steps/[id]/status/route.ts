import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getStepById } from "@/lib/planSteps";
import { isStepStatus } from "@/lib/planDisplay";
import { setEventStatus } from "@/lib/events";
import { checkStatusChange, notifyIfMeetingCancelled } from "@/lib/itemStatusServer";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// A step's status is its calendar event's (0.4.73), so this is the same
// change as PATCH /api/events/[id]/status, reached from the plan page. Who
// may set what is the one rule for every meeting/task (lib/itemStatus.ts):
// the people involved and anyone above a task's assignee, plus Admins — it
// was Admin-only before. Done still has to pass the step's gate.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  if (!isStepStatus(body?.status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const step = await getStepById(id);
  if (!step) return NextResponse.json({ error: goneMessage("step") }, { status: 404 });

  const check = await checkStatusChange(
    { uid: session.uid, role: session.role },
    step.event_id,
    { type: step.step_type, status: step.status, assignee_id: step.assignee_id, created_by: step.created_by, attendees: step.attendees },
    body.status
  );
  if (!check.ok) return NextResponse.json({ error: check.error, reason: check.reason }, { status: check.httpStatus });

  if (!(await setEventStatus(step.event_id, body.status, session.uid))) {
    return NextResponse.json({ error: goneMessage("step") }, { status: 404 });
  }
  await notifyIfMeetingCancelled({ type: step.step_type, status: step.status }, step.event_id, session.username);
  const updated = await getStepById(id);
  if (!updated) return NextResponse.json({ error: goneMessage("step") }, { status: 404 });
  return NextResponse.json({ step: updated });
}
