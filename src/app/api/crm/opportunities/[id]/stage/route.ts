import { NextRequest, NextResponse } from "next/server";
import { moveCrmOpportunity } from "@/lib/crm";
import { isCrmStage } from "@/lib/crmDisplay";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

// The pipeline board's "Move to" (0.5.114): a new stage, with the stage's
// default probability, and a reason when it's Lost.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  if (!isCrmStage(body?.stage)) return NextResponse.json({ error: "Choose the stage" }, { status: 400 });
  const lostReason = typeof body?.lostReason === "string" ? body.lostReason : "";
  try {
    const opportunity = await moveCrmOpportunity(id, body.stage, lostReason);
    if (!opportunity) return NextResponse.json({ error: goneMessage("opportunity") }, { status: 404 });
    return NextResponse.json({ opportunity });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
