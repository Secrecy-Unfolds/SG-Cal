import { NextRequest, NextResponse } from "next/server";
import { deleteCrmContact, updateCrmContact } from "@/lib/crm";
import { parseCrmContactInput } from "@/lib/crmDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmContactInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const contact = await updateCrmContact(id, parsed.input);
  if (!contact) return NextResponse.json({ error: goneMessage("person") }, { status: 404 });
  return NextResponse.json({ contact });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  if (!(await deleteCrmContact(id))) return NextResponse.json({ error: goneMessage("person") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
