import { NextRequest, NextResponse } from "next/server";
import { deleteObligation, updateObligation } from "@/lib/relationObligations";
import { parseObligationInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("obligation");

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseObligationInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const obligation = await updateObligation(id, parsed.value);
    if (!obligation) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ obligation });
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
  if (!(await deleteObligation(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ ok: true });
}
