import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createObligation, listObligationsForOrg } from "@/lib/relationObligations";
import { parseObligationInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess, relationsConflict } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// What we owe an investor or a government body (0.5.103).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  return NextResponse.json({ obligations: await listObligationsForOrg(id) });
}

export const POST = withSaveKey("relation_obligation", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseObligationInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const obligation = await createObligation(id, parsed.value, access.session.uid);
    if (!obligation) return NextResponse.json({ error: goneMessage("organization") }, { status: 404 });
    return NextResponse.json({ obligation }, { status: 201 });
  } catch (err) {
    const conflict = relationsConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
