import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { issueRoundShares } from "@/lib/capTable";
import { parseRoundIssueInput } from "@/lib/capTableDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";
import { todayMuscat } from "@/lib/time";

export const runtime = "nodejs";

// Issues a funding round's shares on the cap table (0.5.125): its invested
// investors not on it yet, at the round's price, and the SAFEs and notes
// picked to convert.
export const POST = withSaveKey("cap_round_issue", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseRoundIssueInput(await req.json().catch(() => null), todayMuscat());
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const eventId = await issueRoundShares(id, parsed.value, access.session.uid);
    if (eventId === null) return NextResponse.json({ error: goneMessage("funding round") }, { status: 404 });
    return NextResponse.json({ id: eventId }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
