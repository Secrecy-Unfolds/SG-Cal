import { NextRequest, NextResponse } from "next/server";
import { acceptCrmQuote, rejectCrmQuote, sendCrmQuote } from "@/lib/crmQuotes";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A quotation's steps (0.5.117): send (draft → sent), accept (sent → a
// draft sales order, the opportunity Won, the customer to Accounting),
// reject (sent → rejected, with a reason). Edit on Sales.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const action = body?.action;
  try {
    if (action === "send") {
      const quote = await sendCrmQuote(id);
      if (!quote) return NextResponse.json({ error: goneMessage("quotation") }, { status: 404 });
      return NextResponse.json({ quote });
    }
    if (action === "accept") {
      const result = await acceptCrmQuote(id, access.session.uid);
      if (!result) return NextResponse.json({ error: goneMessage("quotation") }, { status: 404 });
      return NextResponse.json(result);
    }
    if (action === "reject") {
      const quote = await rejectCrmQuote(id, typeof body?.reason === "string" ? body.reason : "", access.session.uid);
      if (!quote) return NextResponse.json({ error: goneMessage("quotation") }, { status: 404 });
      return NextResponse.json({ quote });
    }
    return NextResponse.json({ error: "Choose send, accept or reject" }, { status: 400 });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
