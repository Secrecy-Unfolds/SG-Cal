import { NextRequest, NextResponse } from "next/server";
import { setFollowUpDone } from "@/lib/relationInteractions";
import { parseId, relationsAccess } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Marks a follow-up done, or open again (0.5.101). Repeating it changes
// nothing: done keeps who did it first.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  if (typeof body?.done !== "boolean") return NextResponse.json({ error: "Say done or not" }, { status: 400 });
  const result = await setFollowUpDone(id, body.done, access.session.uid);
  if (result === null) return NextResponse.json({ error: goneMessage("entry") }, { status: 404 });
  if (result === "none") return NextResponse.json({ error: "This entry has no follow-up" }, { status: 400 });
  return NextResponse.json({ interaction: result });
}
