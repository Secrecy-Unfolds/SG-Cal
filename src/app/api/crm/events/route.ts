import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmEvent } from "@/lib/crmEvents";
import { parseCrmEventInput } from "@/lib/crmEventsDisplay";
import { crmAccess, crmConflict } from "@/lib/crmRoute";

export const runtime = "nodejs";

// An exhibition, conference, demo day or campaign (0.5.121, Customer
// Relations item 10). Edit on Sales.
export const POST = withSaveKey("crm_event", async (req: NextRequest) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const parsed = parseCrmEventInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const saved = await createCrmEvent(parsed.input, access.session.uid);
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
