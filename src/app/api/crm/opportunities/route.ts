import { NextRequest, NextResponse } from "next/server";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createCrmOpportunity, listCrmOpportunities } from "@/lib/crm";
import { parseCrmOpportunityInput } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// Customer Relations part 2 (0.5.114): the pipeline, or one customer's
// opportunities (?customer=).
export async function GET(req: NextRequest) {
  const access = await crmAccess("view");
  if (!access.ok) return access.response;
  const customerId = parseCrmId(new URL(req.url).searchParams.get("customer") ?? "");
  return NextResponse.json({ opportunities: await listCrmOpportunities({ customerId }) });
}

export const POST = withSaveKey("crm_opportunity", async (req: NextRequest) => {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const parsed = parseCrmOpportunityInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const decimals = moneyDecimalsError(parsed.input.currency, { Value: parsed.input.value });
  if (decimals) return NextResponse.json({ error: decimals }, { status: 400 });
  try {
    const opportunity = await createCrmOpportunity(parsed.input, access.session.uid);
    if (!opportunity) return NextResponse.json({ error: goneMessage("customer") }, { status: 404 });
    return NextResponse.json({ opportunity }, { status: 201 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
});
