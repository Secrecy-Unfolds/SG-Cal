import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmActivity } from "@/lib/crmActivities";
import { parseCrmActivityInput } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Customer Relations part 3 (0.5.115): log a meeting, call, email, demo,
// site visit, exhibition or a note with a customer or prospect.
export const POST = withSaveKey("crm_activity", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmActivityInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const saved = await createCrmActivity(id, parsed.input, access.session.uid);
    if (!saved) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
