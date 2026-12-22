import { NextRequest, NextResponse } from "next/server";
import { deleteCapHolder, updateCapHolder } from "@/lib/capTable";
import { parseCapHolderInput } from "@/lib/capTableDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("holder");

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCapHolderInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const holder = await updateCapHolder(id, parsed.value);
    if (!holder) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ holder });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Only a holder with nothing on the cap table.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    if (!(await deleteCapHolder(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
  return NextResponse.json({ ok: true });
}
