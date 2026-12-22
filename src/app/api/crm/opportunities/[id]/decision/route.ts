import { NextRequest, NextResponse } from "next/server";
import { decideCrmBid } from "@/lib/crmTenders";
import { parseCrmBidDecisionInput } from "@/lib/crmDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// A tender's bid / no-bid decision with its scorecard (0.5.116). Approve on
// Sales (Admin-level by default). No bid closes the opportunity as Lost.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("approve");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmBidDecisionInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const tender = await decideCrmBid(id, parsed.input, access.session.uid);
  if (!tender) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
  return NextResponse.json({ tender });
}
