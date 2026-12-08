import { NextRequest, NextResponse } from "next/server";
import { linkSupport, listLinkableSupport, unlinkSupport } from "@/lib/governmentRequests";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const GONE = goneMessage("request");

// The support records Accounting made for this body that the request can
// link (0.5.103): recording the money is the accountant's.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const support = await listLinkableSupport(id);
  if (!support) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ support });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const supportId = parseId(String(body?.supportId ?? ""));
  if (!supportId) return NextResponse.json({ error: "Pick the support record" }, { status: 400 });
  try {
    const request = await linkSupport(id, supportId, access.session.uid);
    if (!request) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ request });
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
  const request = await unlinkSupport(id, access.session.uid);
  if (!request) return NextResponse.json({ error: GONE }, { status: 404 });
  return NextResponse.json({ request });
}
