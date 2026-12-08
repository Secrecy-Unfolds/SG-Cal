import { NextRequest, NextResponse } from "next/server";
import { getRoundEntry, removeFromRound, updateRoundEntry } from "@/lib/fundingRounds";
import { parseRoundEntryInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("round entry");

// An investor's amounts and notes in a round (0.5.102).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getRoundEntry(id);
  if (!current) return NextResponse.json({ error: GONE }, { status: 404 });
  const parsed = parseRoundEntryInput(await req.json().catch(() => null), current.round_currency);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const entry = await updateRoundEntry(id, parsed.value);
    if (!entry) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ entry });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    if (!(await removeFromRound(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
  return NextResponse.json({ ok: true });
}
