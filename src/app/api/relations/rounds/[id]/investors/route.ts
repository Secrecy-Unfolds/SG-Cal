import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { addInvestorToRound, getRound } from "@/lib/fundingRounds";
import { parseRoundEntryInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Adds an investor to a round, at Identified (0.5.102).
export const POST = withSaveKey("round_investor", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const round = await getRound(id);
  if (!round) return NextResponse.json({ error: goneMessage("round") }, { status: 404 });
  const body = await req.json().catch(() => null);
  const orgId = parseId(String(body?.orgId ?? ""));
  if (!orgId) return NextResponse.json({ error: "Pick the investor" }, { status: 400 });
  const parsed = parseRoundEntryInput({ expectedAmount: body?.expectedAmount, notes: body?.notes }, round.currency);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const entry = await addInvestorToRound(id, orgId, { expectedAmount: parsed.value.expectedAmount, notes: parsed.value.notes }, access.session.uid);
    if (!entry) return NextResponse.json({ error: goneMessage("round") }, { status: 404 });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
