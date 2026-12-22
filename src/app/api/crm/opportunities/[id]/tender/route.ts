import { NextRequest, NextResponse } from "next/server";
import { saveCrmTender } from "@/lib/crmTenders";
import { parseCrmTenderInput } from "@/lib/crmDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A tender opportunity's details (0.5.116): reference, issuing body,
// deadlines, bid bond. Edit on Sales; the decision is separate.
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmTenderInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.input.bidBondAmount !== null) {
    const decimals = moneyDecimalsError(parsed.input.bidBondCurrency, { "Bid bond": parsed.input.bidBondAmount });
    if (decimals) return NextResponse.json({ error: decimals }, { status: 400 });
  }
  const tender = await saveCrmTender(id, parsed.input);
  if (!tender) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
  return NextResponse.json({ tender });
}
