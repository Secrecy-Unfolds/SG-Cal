import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { withSaveKey } from "@/lib/saveKeyServer";
import { createPaymentRun, listPaymentRuns, paymentRunRoles } from "@/lib/paymentRuns";
import { paymentRunErrorResponse } from "./_errors";

export const runtime = "nodejs";

// Payment runs (0.5.91, A3 phase d): the accountant (Approve on Accounting)
// and the releasers (the CEO, the Super Admin) see them.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const roles = await paymentRunRoles(session);
  if (!roles.canPrepare && !roles.canRelease) return NextResponse.json({ error: "Only the accountant, the CEO or the Super Admin sees payment runs" }, { status: 403 });
  return NextResponse.json({ runs: await listPaymentRuns(), roles });
}

// A new draft run: { financialAccountId, payDate, note }. The accountant.
export const POST = withSaveKey("payment-run", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await paymentRunRoles(session)).canPrepare) return NextResponse.json({ error: "Only the accountant prepares payment runs" }, { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    const id = await createPaymentRun(
      { financialAccountId: Number(body?.financialAccountId), payDate: typeof body?.payDate === "string" ? body.payDate : "", note: typeof body?.note === "string" ? body.note : "" },
      session
    );
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    return paymentRunErrorResponse(err);
  }
});
