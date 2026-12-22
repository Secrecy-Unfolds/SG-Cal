import { NextRequest, NextResponse } from "next/server";
import { undoLatestCapEvent } from "@/lib/capTable";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Undoes the cap table's latest entry (0.5.125); any other is refused.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    const undone = await undoLatestCapEvent(id);
    if (!undone) return NextResponse.json({ error: goneMessage("entry", "undone") }, { status: 404 });
    return NextResponse.json({ ok: true, kind: undone.kind });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
