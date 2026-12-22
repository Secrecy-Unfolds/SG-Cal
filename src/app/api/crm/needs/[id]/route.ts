import { NextRequest, NextResponse } from "next/server";
import { deleteCrmNeed, updateCrmNeed } from "@/lib/crmProfile";
import { parseCrmNeedInput } from "@/lib/crmProfileDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// One of a customer's mission needs (0.5.120). Edit on Sales.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmNeedInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const need = await updateCrmNeed(id, parsed.input);
    if (!need) return NextResponse.json({ error: goneMessage("need") }, { status: 404 });
    return NextResponse.json({ need });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  if (!(await deleteCrmNeed(id))) return NextResponse.json({ error: goneMessage("need") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
