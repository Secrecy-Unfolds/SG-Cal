import { NextRequest, NextResponse } from "next/server";
import { deleteCapConvertible, updateCapConvertible } from "@/lib/capTable";
import { parseCapConvertibleInput } from "@/lib/capTableDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";
import { todayMuscat } from "@/lib/time";

export const runtime = "nodejs";

const GONE = goneMessage("SAFE or note");

// Its terms, or cancelled; fixed once it has converted.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCapConvertibleInput(await req.json().catch(() => null), todayMuscat());
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const convertible = await updateCapConvertible(id, parsed.value);
    if (!convertible) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ convertible });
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
    if (!(await deleteCapConvertible(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
  return NextResponse.json({ ok: true });
}
