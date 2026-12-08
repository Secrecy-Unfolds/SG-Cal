import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createPayout, getInvestmentById, listPayoutsForInvestment } from "@/lib/investors";
import { goneMessage } from "@/lib/notFound";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { bankAccountError, parseBankAccountId } from "@/lib/financialAccounts";
import { closedPeriodError } from "@/lib/periodClosing";

export const runtime = "nodejs";

function parseId(idParam: string): number | null {
  const id = Number(idParam);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const payouts = await listPayoutsForInvestment(id);
  return NextResponse.json({ payouts });
}

// Payouts are recorded against a loan investment's repayments, or an
// equity investment's distributions — they don't themselves post to
// capital_entries (money leaving isn't "capital raised"), so this is a
// simple record, not an auto-posting flow like createInvestment().
// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("payout", async (req: NextRequest, { params }: { params: { id: string } }) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // 0.5.91 (A3, the user: money goes out through a released payment run).
  if (session.role !== "super_admin") {
    return NextResponse.json({ error: "Payments go through a payment run (Accounting → Payment runs), released by the CEO or the Super Admin; only the Super Admin records one directly" }, { status: 403 });
  }

  const investmentId = parseId(params.id);
  if (!investmentId) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const investment = await getInvestmentById(investmentId);
  if (!investment) return NextResponse.json({ error: goneMessage("investment") }, { status: 404 });

  const body = await req.json().catch(() => null);
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : investment.currency;
  const date = typeof body?.date === "string" && body.date ? body.date : todayMuscat();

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

  const payout = await withGlPosting(glActor(session), () => createPayout({ investmentId, amount, currency, date, createdBy: session.uid, financialAccountId }));
  return NextResponse.json({ payout }, { status: 201 });
});
