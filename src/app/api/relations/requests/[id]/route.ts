import { NextRequest, NextResponse } from "next/server";
import { deleteRequest, getRequest, updateRequest } from "@/lib/governmentRequests";
import { parseRequestInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("request");

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const request = await getRequest(id);
  if (!request) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ request });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseRequestInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const request = await updateRequest(id, parsed.value);
    if (!request) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ request });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Its obligations go with it; refused while its support record is linked.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    if (!(await deleteRequest(id))) return NextResponse.json({ error: GONE }, { status: 404 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
  return NextResponse.json({ ok: true });
}
