import { NextRequest, NextResponse } from "next/server";
import { setCrmLeadStatus } from "@/lib/crmEvents";
import { crmAccess, crmConflict, parseCrmId } from "@/lib/crmRoute";
import { goneMessage } from "@/lib/notFound";

export const runtime = "nodejs";

const ALLOWED = ["new", "contacted", "discarded"] as const;

// Contacted, Discarded or back to New (0.5.121). Edit on Sales.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const access = await crmAccess("edit");
  if (!access.ok) return access.response;
  const id = parseCrmId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { status?: unknown } | null;
  const status = ALLOWED.find((s) => s === body?.status);
  if (!status) return NextResponse.json({ error: "Choose New, Contacted or Discarded" }, { status: 400 });
  try {
    const lead = await setCrmLeadStatus(id, status);
    if (!lead) return NextResponse.json({ error: goneMessage("lead") }, { status: 404 });
    return NextResponse.json({ lead });
  } catch (err) {
    const conflict = crmConflict(err);
    if (conflict) return conflict;
    throw err;
  }
}
