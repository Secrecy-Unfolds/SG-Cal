import { NextRequest, NextResponse } from "next/server";
import { deleteCrmPartner, saveCrmPartner } from "@/lib/crmPartners";
import { parseCrmPartnerInput } from "@/lib/crmPartnersDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A partner's agreement (0.5.124, Customer Relations item 11): set it up or
// change it (PUT), or remove it (DELETE). Edit on Sales.
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmPartnerInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.input.basis === "fixed") {
    const decimals = moneyDecimalsError(parsed.input.currency, { "Fixed fee": parsed.input.amount });
    if (decimals) return NextResponse.json({ error: decimals }, { status: 400 });
  }
  try {
    const partner = await saveCrmPartner(id, parsed.input, access.session.uid);
    if (!partner) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
    return NextResponse.json({ partner });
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
  try {
    if (!(await deleteCrmPartner(id))) return NextResponse.json({ error: "It has no partner agreement (any more)" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
