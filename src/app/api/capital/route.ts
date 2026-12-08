import { todayMuscat } from "@/lib/time";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isAdminLevel } from "@/lib/users";
import { canAccessModule } from "@/lib/orgModules";
import { createCapitalEntry, listCapitalEntriesPage } from "@/lib/capital";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { isCapitalSource } from "@/lib/capitalDisplay";
import { withSaveKey } from "@/lib/saveKeyServer";
import { glActor, withGlPosting } from "@/lib/gl/postings";
import { moneyDecimalsError } from "@/lib/moneyPrecision";
import { bankAccountError, parseBankAccountId } from "@/lib/financialAccounts";
import { closedPeriodError } from "@/lib/periodClosing";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role) && !(await canAccessModule(session, "accounting"))) {
    return NextResponse.json({ error: "Only Admins and Super Admins can view this" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Number(searchParams.get("page")) || 1;
  const pageSize = Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE;
  const { rows, total } = await listCapitalEntriesPage(page, pageSize);
  return NextResponse.json({ entries: rows, total });
}

// Manual entries only — owner contributions, loans, grants, "other".
// Investor/government-support money is posted via /api/investments and
// /api/government-support instead, which link back to their source record.
// withSaveKey: a retry from the same form after a lost reply gets the first
// reply back instead of creating a second record (lib/saveKeyServer.ts).
export const POST = withSaveKey("capital-entry", async (req: NextRequest) => {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminLevel(session.role)) {
    return NextResponse.json({ error: "Only Admins and Super Admins can add capital entries" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const source = isCapitalSource(body?.source) ? body.source : null;
  const amount = typeof body?.amount === "number" ? body.amount : NaN;
  const currency = typeof body?.currency === "string" && body.currency.trim() ? body.currency.trim() : "OMR";
  const date = typeof body?.date === "string" && body.date ? body.date : todayMuscat();
  const description = typeof body?.description === "string" ? body.description.trim() : "";

  if (!source) return NextResponse.json({ error: "Invalid source" }, { status: 400 });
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

  const entry = await withGlPosting(glActor(session), () => createCapitalEntry({ source, amount, currency, date, description, createdBy: session.uid, financialAccountId }));
  return NextResponse.json({ entry }, { status: 201 });
});
