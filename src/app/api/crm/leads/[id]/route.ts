import { NextRequest, NextResponse } from "next/server";
import { deleteCrmLead, updateCrmLead } from "@/lib/crmEvents";
import { parseCrmLeadInput } from "@/lib/crmEventsDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmLeadInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const lead = await updateCrmLead(id, parsed.input);
    if (!lead) return NextResponse.json({ error: goneMessage("lead") }, { status: 404 });
    return NextResponse.json({ lead });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  if (!(await deleteCrmLead(id))) return NextResponse.json({ error: goneMessage("lead") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
