import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createRelationContact, listRelationContacts } from "@/lib/relations";
import { parseRelationContactInput } from "@/lib/relationsDisplay";
import { parseId, relationsAccess } from "@/lib/relationsRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// The people we deal with at one investor or government body (0.5.100).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await relationsAccess("view");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  return NextResponse.json({ contacts: await listRelationContacts(id) });
}

export const POST = withSaveKey("relation_contact", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await relationsAccess("edit");
  if (!access.ok) return access.response;
  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseRelationContactInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const contact = await createRelationContact(id, parsed.value, access.session.uid);
  if (!contact) return NextResponse.json({ error: goneMessage("organization") }, { status: 404 });
  return NextResponse.json({ contact }, { status: 201 });
});
