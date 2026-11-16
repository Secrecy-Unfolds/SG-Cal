import { NextRequest, NextResponse } from "next/server";
import { isStepStatus } from "@/lib/planDisplay";
import { checkStatusChange, notifyIfMeetingCancelled } from "@/lib/itemStatusServer";
import { getSession } from "@/lib/auth";
import { findMissingUserIds, isAdminLevel, MISSING_USER_ERROR } from "@/lib/users";
import { checkStepPrerequisites, deleteStep, getStepById, setStepPrerequisites, updateStep } from "@/lib/planSteps";
import { isDeliverableKind, type DeliverableKind } from "@/lib/planDeliverables";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can edit steps" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getStepById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("step") }, { status: 404 });

  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  // "Description / notes" — one field since 0.4.76 (was the step's own notes).
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const startAtStr = typeof body?.startAt === "string" ? body.startAt : "";
  const endAtStr = typeof body?.endAt === "string" ? body.endAt : "";
  const assigneeId = typeof body?.assigneeId === "number" ? body.assigneeId : null;
  const attendeeIds: number[] | undefined = Array.isArray(body?.attendeeIds)
    ? body.attendeeIds.filter((aid: unknown): aid is number => typeof aid === "number")
    : undefined;
  const requiresDeliverable = body?.requiresDeliverable === true;
  const prerequisiteStepIds: number[] | undefined = Array.isArray(body?.prerequisiteStepIds)
    ? body.prerequisiteStepIds.filter((pid: unknown): pid is number => typeof pid === "number")
    : undefined;
  const newDeliverableDefs: { kind: DeliverableKind; label: string }[] = Array.isArray(body?.newDeliverableDefs)
    ? body.newDeliverableDefs
        .filter((d: unknown): d is { kind: unknown; label: unknown } => !!d && typeof d === "object")
        .map((d: { kind: unknown; label: unknown }) => ({
          kind: d.kind,
          label: typeof d.label === "string" ? d.label.trim() : "",
        }))
        .filter((d: { kind: unknown; label: string }): d is { kind: DeliverableKind; label: string } =>
          isDeliverableKind(d.kind) && d.label.length > 0
        )
    : [];

  if (!title || !startAtStr) {
    return NextResponse.json({ error: "title and startAt are required" }, { status: 400 });
  }

  const startAt = new Date(startAtStr);
  const endAt = endAtStr ? new Date(endAtStr) : null;
  if (isNaN(startAt.getTime()) || (endAt && isNaN(endAt.getTime()))) {
    return NextResponse.json({ error: "Invalid start/end date" }, { status: 400 });
  }

  // Both checked before the first write (0.4.64): the step's fields used to
  // be saved first and a bad prerequisite rejected after — an error shown
  // for an edit that had in fact half-landed.
  if (prerequisiteStepIds !== undefined) {
    const prereqCheck = await checkStepPrerequisites(id, existing.plan_id, prerequisiteStepIds);
    if (!prereqCheck.ok) return NextResponse.json({ error: prereqCheck.error }, { status: 400 });
  }
  if (attendeeIds && (await findMissingUserIds(attendeeIds)).length > 0) {
    return NextResponse.json({ error: MISSING_USER_ERROR }, { status: 409 });
  }
  // The shared form's status (0.4.76) — the one rule and the step's Done
  // gate, same as PATCH .../status.
  const status = isStepStatus(body?.status) ? body.status : undefined;
  if (status !== undefined) {
    const check = await checkStatusChange(
      { uid: session.uid, role: session.role },
      existing.event_id,
      {
        type: existing.step_type,
        status: existing.status,
        assignee_id: existing.assignee_id,
        created_by: existing.created_by,
        attendees: existing.attendees,
      },
      status
    );
    if (!check.ok) return NextResponse.json({ error: check.error, reason: check.reason }, { status: check.httpStatus });
  }

  const result = await updateStep(id, {
    title,
    description,
    startAt,
    endAt,
    assigneeId,
    attendeeIds,
    requiresDeliverable,
    newDeliverableDefs,
    actorUid: session.uid,
    status,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  if (prerequisiteStepIds !== undefined) {
    const prereqResult = await setStepPrerequisites(id, existing.plan_id, prerequisiteStepIds);
    if (!prereqResult.ok) return NextResponse.json({ error: prereqResult.error }, { status: 400 });
  }

  await notifyIfMeetingCancelled({ type: existing.step_type, status: existing.status }, existing.event_id, session.username);
  const step = await getStepById(id);
  return NextResponse.json({ step });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can delete steps" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const existing = await getStepById(id);
  if (!existing) return NextResponse.json({ error: goneMessage("step") }, { status: 404 });

  await deleteStep(id);
  return NextResponse.json({ ok: true });
}
