import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmNeed } from "@/lib/crmProfile";
import { parseCrmNeedInput } from "@/lib/crmProfileDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A customer's mission need (0.5.120, Customer Relations item 8).
export const POST = withSaveKey("crm_need", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmNeedInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const need = await createCrmNeed(id, parsed.input, access.session.uid);
    if (!need) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
    return NextResponse.json({ need }, { status: 201 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
