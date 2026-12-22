import { NextRequest, NextResponse } from "next/server";
import { saveCrmDueDiligence } from "@/lib/crmPartners";
import { parseCrmDueDiligenceInput } from "@/lib/crmPartnersDisplay";
import { crmAccess, parseCrmId } from "@/lib/crmRoute";

export const runtime = "nodejs";

// A partner's due-diligence checks and notes (0.5.124). Edit on Sales.
// Unticking a check takes back an approval.
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const input = parseCrmDueDiligenceInput(await req.json().catch(() => null));
  const partner = await saveCrmDueDiligence(id, input);
  if (!partner) return NextResponse.json({ error: "Set up the partner agreement first" }, { status: 404 });
  return NextResponse.json({ partner });
}
