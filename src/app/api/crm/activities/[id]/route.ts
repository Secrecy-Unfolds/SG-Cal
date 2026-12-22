import { NextRequest, NextResponse } from "next/server";
import { removeCrmActivity, updateCrmActivity } from "@/lib/crmActivities";
import { parseCrmActivityInput } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmActivityInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const saved = await updateCrmActivity(id, parsed.input, access.session.uid);
    if (!saved) return NextResponse.json({ error: goneMessage("entry") }, { status: 404 });
    return NextResponse.json(saved);
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Its Calendar meeting, if any, stays.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  if (!(await removeCrmActivity(id))) return NextResponse.json({ error: goneMessage("entry") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
