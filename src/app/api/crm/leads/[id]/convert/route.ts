import { NextRequest, NextResponse } from "next/server";
import { convertCrmLead } from "@/lib/crmEvents";
import { parseCrmLeadConvertInput } from "@/lib/crmEventsDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A lead becomes a customer's person (a new prospect or an existing
// customer), maybe with an opportunity, all or nothing (0.5.121). Edit on Sales.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmLeadConvertInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const lead = await convertCrmLead(id, parsed.input, access.session.uid);
    if (!lead) return NextResponse.json({ error: goneMessage("lead") }, { status: 404 });
    return NextResponse.json({ lead });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
