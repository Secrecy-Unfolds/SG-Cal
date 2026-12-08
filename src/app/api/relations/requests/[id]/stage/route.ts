import { NextRequest, NextResponse } from "next/server";
import { changeRequestStage, getRequest } from "@/lib/governmentRequests";
import { parseRequestStageChange } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Moves a request to another stage (0.5.103). Approved with an amount hands
// the body to Accounting and emails the accountant; Received comes only from
// linking the support record (../support).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getRequest(id);
  if (!current) return NextResponse.json({ error: goneMessage("request") }, { status: 404 });
  const parsed = parseRequestStageChange(await req.json().catch(() => null), current.currency);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const request = await changeRequestStage(id, parsed.value, { id: access.session.uid, name: access.session.username });
    if (!request) return NextResponse.json({ error: goneMessage("request") }, { status: 404 });
    return NextResponse.json({ request });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
