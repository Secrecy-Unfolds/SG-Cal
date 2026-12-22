import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmAsset } from "@/lib/crmProfile";
import { parseCrmAssetInput } from "@/lib/crmProfileDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// An asset in a customer's fleet (0.5.120, Customer Relations item 8).
export const POST = withSaveKey("crm_asset", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmAssetInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const asset = await createCrmAsset(id, parsed.input, access.session.uid);
  if (!asset) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  return NextResponse.json({ asset }, { status: 201 });
});
