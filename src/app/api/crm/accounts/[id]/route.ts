import { NextRequest, NextResponse } from "next/server";
import { deleteCrmAccount, getCrmAccount, listCrmContacts, updateCrmAccount } from "@/lib/crm";
import { parseCrmAccountInput } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("view");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const account = await getCrmAccount(id);
  if (!account) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
  return NextResponse.json({ account, contacts: await listCrmContacts(id) });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmAccountInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const account = await updateCrmAccount(id, parsed.input);
    if (!account) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
    return NextResponse.json({ account });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}

// Only a prospect Accounting hasn't got, with no orders or invoices.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  try {
    const deleted = await deleteCrmAccount(id);
    if (!deleted) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
