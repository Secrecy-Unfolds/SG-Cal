import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getPaymentRun, paymentRunCandidates, paymentRunRoles } from "@/lib/paymentRuns";

export const runtime = "nodejs";

// One run with its items, and (a draft, for the accountant) what can be
// added to it.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const roles = await paymentRunRoles(session);
  if (!roles.canPrepare && !roles.canRelease) return NextResponse.json({ error: "Only the accountant, the CEO or the Super Admin sees payment runs" }, { status: 403 });
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const found = await getPaymentRun(id);
  if (!found) return NextResponse.json({ error: "That payment run no longer exists" }, { status: 404 });
  const candidates = found.run.status === "draft" && roles.canPrepare ? await paymentRunCandidates(id) : null;
  return NextResponse.json({ ...found, candidates, roles });
}
