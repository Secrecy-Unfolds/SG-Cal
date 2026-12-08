import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { withSaveKey } from "@/lib/saveKeyServer";
import { payrollRoles } from "@/lib/payroll";
import { listBatches, prepareBatch } from "@/lib/payrollBatches";
import { payrollErrorResponse } from "./_errors";

export const runtime = "nodejs";

// Payroll batches (0.5.93, phase e part 2): HR, the accountant and the
// releaser see them (pay data: rule 4 widened to these roles, the user's
// choice).
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const roles = await payrollRoles(session);
  if (!roles.isHr && !roles.isAccountant && !roles.isReleaser) return NextResponse.json({ error: "Only HR, the accountant or the releaser sees payroll" }, { status: 403 });
  return NextResponse.json({ batches: await listBatches(), roles });
}

// HR prepares a month: { month: "YYYY-MM", payDate, financialAccountId }.
export const POST = withSaveKey("payroll-batch", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await payrollRoles(session)).isHr) return NextResponse.json({ error: "Only HR prepares payroll" }, { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    const id = await prepareBatch(
      typeof body?.month === "string" ? body.month : "",
      {
        payDate: typeof body?.payDate === "string" && body.payDate ? body.payDate : null,
        financialAccountId: Number.isInteger(body?.financialAccountId) ? body.financialAccountId : null,
      },
      session
    );
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    return payrollErrorResponse(err);
  }
});
