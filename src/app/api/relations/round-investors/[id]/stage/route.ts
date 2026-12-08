import { NextRequest, NextResponse } from "next/server";
import { changeStage, getRoundEntry } from "@/lib/fundingRounds";
import { isRoundStage, parseRoundEntryInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Moves an investor to another stage (0.5.102). Committed needs the amount,
// hands the investor to Accounting and emails the accountant; Invested comes
// only from linking the investment (../investment).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getRoundEntry(id);
  if (!current) return NextResponse.json({ error: goneMessage("round entry") }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (!isRoundStage(body?.stage)) return NextResponse.json({ error: "Pick the stage" }, { status: 400 });
  const extra = parseRoundEntryInput(
    { committedAmount: body?.committedAmount, committedOn: body?.committedOn, declinedReason: body?.declinedReason },
    current.round_currency
  );
  if (!extra.ok) return NextResponse.json({ error: extra.error }, { status: 400 });
  try {
    const entry = await changeStage(
      id,
      { stage: body.stage, committedAmount: extra.value.committedAmount, committedOn: extra.value.committedOn, declinedReason: extra.value.declinedReason },
      { id: access.session.uid, name: access.session.username }
    );
    if (!entry) return NextResponse.json({ error: goneMessage("round entry") }, { status: 404 });
    return NextResponse.json({ entry });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
