import { NextRequest, NextResponse } from "next/server";
import { deleteRound, getRound, listRoundEntries, updateRound } from "@/lib/fundingRounds";
import { parseRoundInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("round");

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const round = await getRound(id);
  if (!round) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ round, investors: await listRoundEntries(id) });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseRoundInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const round = await updateRound(id, parsed.value);
    if (!round) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ round });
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
    if (!(await deleteRound(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
  return NextResponse.json({ ok: true });
}
