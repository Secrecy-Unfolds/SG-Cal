import { NextRequest, NextResponse } from "next/server";
import { deleteInteraction, updateInteraction } from "@/lib/relationInteractions";
import { parseInteractionInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("entry");

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseInteractionInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const saved = await updateInteraction(id, parsed.value, access.session.uid);
    if (!saved) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json(saved);
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Its Calendar meeting, if any, stays: delete it there if it's cancelled.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  if (!(await deleteInteraction(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ ok: true });
}
