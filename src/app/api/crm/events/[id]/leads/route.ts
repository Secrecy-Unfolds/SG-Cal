import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmLead } from "@/lib/crmEvents";
import { parseCrmLeadInput } from "@/lib/crmEventsDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A lead met at an event (0.5.121). Edit on Sales.
export const POST = withSaveKey("crm_lead", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmLeadInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const lead = await createCrmLead(id, parsed.input, access.session.uid);
    if (!lead) return NextResponse.json({ error: goneMessage("event") }, { status: 404 });
    return NextResponse.json({ lead }, { status: 201 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
