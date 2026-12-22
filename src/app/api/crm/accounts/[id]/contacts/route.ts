import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmContact } from "@/lib/crm";
import { parseCrmContactInput } from "@/lib/crmDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A person at a customer or prospect (0.5.113).
export const POST = withSaveKey("crm_contact", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmContactInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const contact = await createCrmContact(id, parsed.input, access.session.uid);
  if (!contact) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  return NextResponse.json({ contact }, { status: 201 });
});
