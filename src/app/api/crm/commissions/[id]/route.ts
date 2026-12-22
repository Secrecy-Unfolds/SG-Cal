import { NextRequest, NextResponse } from "next/server";
import { getCrmCommission, removeCrmCommission, updateCrmCommission } from "@/lib/crmPartners";
import { parseCrmCommissionInput } from "@/lib/crmPartnersDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { moneyDecimalsError } from "@/lib/moneyPrecision";

export const runtime = "nodejs";

const GONE = "That partner is no longer on the deal (it may have been removed)";

// A partner's terms on one deal (0.5.124): change them (PATCH) or take the
// partner off the deal (DELETE), while its commission isn't approved. Edit
// on Sales.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const current = await getCrmCommission(id);
  if (!current) return NextResponse.json({ error: GONE }, { status: 404 });
  const parsed = parseCrmCommissionInput(await req.json().catch(() => null), current.deal_currency, false);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.input.basis === "fixed") {
    const decimals = moneyDecimalsError(parsed.input.currency, { "Fixed fee": parsed.input.amount });
    if (decimals) return NextResponse.json({ error: decimals }, { status: 400 });
  }
  try {
    const commission = await updateCrmCommission(id, parsed.input);
    if (!commission) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ commission });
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
    if (!(await removeCrmCommission(id))) return NextResponse.json({ error: GONE }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
