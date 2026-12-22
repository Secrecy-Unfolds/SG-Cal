import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { getCrmOpportunity } from "@/lib/crm";
import { addCrmCommission } from "@/lib/crmPartners";
import { parseCrmCommissionInput } from "@/lib/crmPartnersDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Puts a partner on a deal with this deal's commission terms (0.5.124).
// Edit on Sales. The partner needs approved due diligence and an agreement
// that hasn't ended.
export const POST = withSaveKey("crm_commission", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const deal = await getCrmOpportunity(id);
  if (!deal) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
  const parsed = parseCrmCommissionInput(await req.json().catch(() => null), deal.currency, true);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.input.basis === "fixed") {
    const decimals = moneyDecimalsError(parsed.input.currency, { "Fixed fee": parsed.input.amount });
    if (decimals) return NextResponse.json({ error: decimals }, { status: 400 });
  }
  try {
    const commission = await addCrmCommission(id, parsed.input, access.session.uid);
    if (!commission) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
    return NextResponse.json({ commission }, { status: 201 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
