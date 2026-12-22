import { NextRequest, NextResponse } from "next/server";
import { decideCrmDueDiligence } from "@/lib/crmPartners";
import { parseCrmDdDecisionInput } from "@/lib/crmPartnersDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";

export const runtime = "nodejs";

// Approves or rejects a partner's due diligence (0.5.124). Approve on Sales
// (Admin-level by default). Approving needs all three checks ticked.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("approve");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = parseCrmDdDecisionInput(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const partner = await decideCrmDueDiligence(id, parsed.input, access.session.uid);
    if (!partner) return NextResponse.json({ error: "Set up the partner agreement first" }, { status: 404 });
    return NextResponse.json({ partner });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
