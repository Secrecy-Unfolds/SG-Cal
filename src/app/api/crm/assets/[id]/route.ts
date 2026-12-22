import { NextRequest, NextResponse } from "next/server";
import { deleteCrmAsset, updateCrmAsset } from "@/lib/crmProfile";
import { parseCrmAssetInput } from "@/lib/crmProfileDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// One asset in a customer's fleet (0.5.120). Edit on Sales.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmAssetInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const asset = await updateCrmAsset(id, parsed.input);
  if (!asset) return NextResponse.json({ error: goneMessage("asset") }, { status: 404 });
  return NextResponse.json({ asset });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  if (!(await deleteCrmAsset(id))) return NextResponse.json({ error: goneMessage("asset") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
