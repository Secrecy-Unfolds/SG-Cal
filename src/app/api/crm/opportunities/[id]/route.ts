import { NextRequest, NextResponse } from "next/server";
import { removeCrmOpportunity, updateCrmOpportunity } from "@/lib/crm";
import { parseCrmOpportunityInput } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmOpportunityInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const decimals = moneyDecimalsError(parsed.input.currency, { Value: parsed.input.value });
  if (decimals) return NextResponse.json({ error: decimals }, { status: 400 });
  try {
    const opportunity = await updateCrmOpportunity(id, parsed.input);
    if (!opportunity) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
    return NextResponse.json({ opportunity });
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
    if (!(await removeCrmOpportunity(id))) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    // 0.5.124: an approved or paid partner commission keeps it.
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
