import { NextRequest, NextResponse } from "next/server";
import { setCrmFollowUpDone } from "@/lib/crmActivities";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Mark a customer follow-up done, or open it again (0.5.115).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  if (typeof body?.done !== "boolean") return NextResponse.json({ error: "Say done or not" }, { status: 400 });
  const result = await setCrmFollowUpDone(id, body.done, access.session.uid);
  if (result === null) return NextResponse.json({ error: goneMessage("entry") }, { status: 404 });
  if (result === "none") return NextResponse.json({ error: "This entry has no follow-up date" }, { status: 409 });
  return NextResponse.json({ activity: result });
}
