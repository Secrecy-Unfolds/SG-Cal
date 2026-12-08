import { NextRequest, NextResponse } from "next/server";
import { setObligationDone } from "@/lib/relationObligations";
import { parseId, relationsAccess } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Marks an obligation done, or open again (0.5.103).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  if (typeof body?.done !== "boolean") return NextResponse.json({ error: "Say done or not" }, { status: 400 });
  const obligation = await setObligationDone(id, body.done, access.session.uid);
  if (!obligation) return NextResponse.json({ error: goneMessage("obligation") }, { status: 404 });
  return NextResponse.json({ obligation });
}
