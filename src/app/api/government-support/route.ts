import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createGovernmentSupport, listGovernmentSupport } from "@/lib/governmentSupport";
import { goneMessage } from "@/lib/notFound";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { bankAccountError, parseBankAccountId } from "@/lib/financialAccounts";
import { closedPeriodError } from "@/lib/periodClosing";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const records = await listGovernmentSupport();
  return NextResponse.json({ records });
}

// Creating a support record auto-posts a matching capital_entries row — see
// createGovernmentSupport() in lib/governmentSupport.ts. `expectations` is
// optional — omitted/empty means no expectation of return, per the v2 plan.
// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("government-support", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add support records" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const supporterId = typeof body?.supporterId === "number" ? body.supporterId : NaN;
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const date = typeof body?.date === "string" && body.date ? body.date : todayMuscat();
  const expectations = typeof body?.expectations === "string" && body.expectations.trim() ? body.expectations.trim() : null;

  if (!Number.isInteger(supporterId) || supporterId <= 0) {
    return NextResponse.json({ error: "A valid supporterId is required" }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "A positive amount is required" }, { status: 400 });
  }
  const decimalsError = moneyDecimalsError(currency, { Amount: amount });
  if (decimalsError) return NextResponse.json({ error: decimalsError }, { status: 400 });
  // 0.5.64: the bank or cash account it moved through (optional).
  const financialAccountId = parseBankAccountId(body?.financialAccountId);
  const accountError = await bankAccountError(financialAccountId, currency);
  if (accountError) return NextResponse.json({ error: accountError }, { status: 400 });
  const periodError = await closedPeriodError(date);
  if (periodError) return NextResponse.json({ error: periodError }, { status: 400 });

  try {
    const record = await withGlPosting(glActor(session), () => createGovernmentSupport({ supporterId, amount, currency, date, expectations, createdBy: session.uid, financialAccountId }));
    return NextResponse.json({ record }, { status: 201 });
  } catch (err: any) {
    if (err?.message === "Supporter not found") {
      return NextResponse.json({ error: goneMessage("supporter") }, { status: 404 });
    }
    throw err;
  }
});
