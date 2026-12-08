import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createInteraction, listInteractions } from "@/lib/relationInteractions";
import { parseInteractionInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// One investor's or government body's meetings, calls, emails, visits and
// documents sent (0.5.101), newest first.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  return NextResponse.json({ interactions: await listInteractions(id) });
}

export const POST = withSaveKey("relation_interaction", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseInteractionInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const saved = await createInteraction(id, parsed.value, access.session.uid);
    if (!saved) return NextResponse.json({ error: goneMessage("organization") }, { status: 404 });
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
