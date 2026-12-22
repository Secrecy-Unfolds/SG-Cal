import { NextRequest, NextResponse } from "next/server";
import { updateCrmProfile } from "@/lib/crmProfile";
import { parseCrmProfileInput } from "@/lib/crmProfileDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A customer's budget cycle and operating areas (0.5.120, Customer Relations
// item 8). Edit on Sales.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmProfileInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!(await updateCrmProfile(id, parsed.input))) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
